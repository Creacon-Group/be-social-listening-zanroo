# Architecture

## Ingestion: ports and adapters

The core only understands `NormalizedMention`. A data source is an adapter implementing `IngestionSource`:

```
Excel upload (now)          Cron / webhook (later)
        │                            │
 IngestionController ────────┬───────┘
                             ▼
                    IngestionService          core: batch, validation, brand mapping, chunked writes
        ┌────────────────────┼────────────────────┐
        ▼                    ▼                    ▼
 IngestionSource      MentionValidator      MentionWriter (port)
 ├ ExcelIngestionSource   BrandResolver       └ PrismaMentionWriter
 └ ApiIngestionSource (phase 2)
```

Adding API ingestion = one new class implementing `IngestionSource`, registered in `ingestion.module.ts`, plus a trigger (cron or webhook) that calls `IngestionService.start({ type: 'API_PULL', ... })`. Core, schema, analytics and FE do not change.

Behaviour:

- Rows are written in chunks of 500. `(projectId, externalId)` is unique and inserts use `INSERT IGNORE`, so re-uploading the same file is safe: duplicates are counted as `skippedRows`.
- Rows without any brand are stored; their keywords are counted in `unmappedKeywords` on the batch.
- On Vercel a batch pauses after `INGESTION_TIME_BUDGET_MS` (default 240 s) with `processedRows` saved; `resume` re-reads the file and skips persisted rows. A `PROCESSING` batch untouched for 5 minutes is considered dead and can be resumed.
- Measured locally (MySQL 8, same machine): the September 2026 file, 77,456 rows / 33 MB, was ingested in 87 s with 0 failed rows.

## Brand mapping

Zanroo exports have no brand column. Brands are derived from the `Keyword` column: exact, case-insensitive match against each brand's name and `aliases`. A keyword may belong to two brands (e.g. "Indosat Ooredoo Hutchison" → Indosat and Tri; "XLSmart" → XL and Smartfren). Aliases are seeded in `prisma/seed.ts` and editable via `PUT /projects/:id/brands/:brandId/aliases` or the admin brand endpoints.

Every mention's keywords are also stored in `mention_keywords` (lowercased). When a brand is created, renamed or its aliases change, `BrandTaggingService.retag` recomputes that brand's `mention_brands` rows from those keywords, so existing data follows the new mapping without a re-upload. `GET /admin/projects/:id/keywords` lists every keyword with its mention count and mapped brands; keywords can be assigned to a brand or marked "not a brand" (`projects.ignoredKeywords`, also hidden from upload warnings).

## Metrics

| Metric | Definition |
|---|---|
| Volume (brand) | Mentions naming the brand; a mention naming two brands counts for both |
| SOV (brand) | Brand volume ÷ sum of all brand volumes × 100 |
| Own brands | Indosat + Tri as one group, unique mentions |
| Own SOV | Own unique mentions ÷ unique mentions naming any brand × 100 |
| Net Sentiment | (positive − negative) ÷ total × 100, from labels. Per project (`projects.nssIncludeNeutral = false`): ÷ (positive + negative) instead |
| Owned / earned | Owned = Zanroo tag `Brand Voice` or an author marked `OFFICIAL` in `account_profiles`; earned = all other mentions |
| Account type | Manual (`account_profiles.accountType`) wins; else Brand Voice → OFFICIAL, Online News/Blog → MEDIA, Zanroo influencer tier tag (Nano…Mega) → KOL, else OTHER |
| Paid / organic | Only from `account_profiles.isPaid`, set by analysts (bulk via `PUT /projects/:id/accounts`); applies to every mention of that author |
| Engagement | Zanroo `Engagements` column (includes video views); breakdown from Likes/Comments/Shares/Views/Bookmarks and reactions in `extra.reactions` |
| Growth | Change against the previous period of the same length; Net Sentiment change in points |
| ratioToOwn | Brand volume ÷ own unique mentions (pending confirmation of the "Ratio" column definition) |

Trends take `?interval=hour|day|week|month|quarter|year` (WIB buckets, weeks start Monday; hourly only up to 31 days). Keywords (`extra.keywords`) keep the raw Zanroo Keyword values, so campaign keywords such as "Activation Tri" can be filtered (`keywords=`) and ranked (`/analytics/keywords`). Re-uploading a file backfills `keywords`, `keywordType` and `reactions` on existing rows.

Date presets (`today`, `7d`, `30d`, `90d`, `365d`) count back from the latest mention in the project, because data arrives in monthly files. Days are WIB calendar days; timestamps are stored in UTC.

## AI Brand Assistant

`POST /projects/:id/assistant/sessions/:sessionId/chat` streams an AI SDK UI message stream (SSE). The model can call three tools that wrap `AnalyticsService` and `MentionsService`: `get_overview`, `compare_brands`, `top_mentions`. The project id is fixed by the server; the dashboard filter is the default and the model may override range/channels/sentiments. History is read from the database (last 20 text messages). Every answer stores `toolCalls`, `filtersSnapshot`, model and token counts.

`top_mentions` sends up to 10 mention texts (280 characters each) to Google. Check the data-use terms of your Gemini key tier before using client data.

## GEO Intelligence (AI visibility)

Module `src/modules/geo`. Measures how AI models answer consumer questions about the category, through SumoPod (OpenAI-compatible, `POST {SUMOPOD_BASE_URL}/chat/completions`).

- **Models**: Gemini and GPT, one API key each (`SUMOPOD_GEMINI_*`, `SUMOPOD_GPT_*`); a model without a key is not run. Capabilities verified on 2026-11-03: Gemini supports `web_search_options` and returns `message.annotations[].url_citation` (title = domain, url = Google redirect); GPT returns no annotations, so it runs in knowledge mode only. `max_tokens` defaults to 4000 because GPT spends most output tokens on reasoning.
- **Modes**: `KNOWLEDGE` (plain chat) and `SEARCH` (Gemini with web search). Results are never combined across modes.
- **Benchmark**: one per project = all `APPROVED` prompts. Editing a prompt adds an immutable version; runs keep the version they used.
- **Once a month**: `geo_batches` is unique on `(projectId, period)` (WIB `YYYY-MM`). Vercel Cron calls `/api/cron/geo` daily; it starts the month's batch on/after `projects.geoRunDay` when `geoEnabled`, and resumes paused batches. Admins can start the month's batch by hand if it has not run; a second batch in the same month answers 409. Failed runs can be retried inside the batch.
- **Execution**: runs (prompt version × model × mode × run number) are processed 3 at a time with a time budget, then paused and resumed (same pattern as Excel ingestion). Transient errors (timeout, network, 429, 5xx, empty answer) are retried twice; invalid model / auth errors fail the run at once. The raw provider response is stored and never modified. API keys are never logged or returned.
- **Evaluation** (`v1`, versioned, re-runnable without new generations): mentions by whole-word alias match (target = all own brands as one group, competitors = other brands); position only from a numbered list in the answer; recommendation and sentiment from the evaluator model (`GEO_EVALUATOR`), kept only when its evidence quote appears in the answer, otherwise `UNCLEAR`. Answers that name no tracked brand skip the evaluator call. Analysts can correct a result.
- **KPIs** (valid answers only): mention rate, recommendation rate, average and normalised position (first = 100, last = 0, single-item list = N/A), AI share of voice (each brand once per answer), any / owned-domain citation rate (null = unavailable, not 0%).

## Access control: roles and per-project permissions

Guards run in order: rate limit → JWT (role re-read from the database on every request, so role changes and deleted users apply at once) → `@Roles` → `ProjectAccessGuard`.

- **Role** (`users.role`) is global. `SUPERADMIN` and `ADMIN` have every permission in every project. `ANALYST` and `VIEWER` only see projects they are a member of.
- **Permissions** are per project, on `project_members.permissions` (JSON array of keys from `src/common/permissions.ts`). `NULL` means "follow the role preset" (`ROLE_PRESETS`): VIEWER reads; ANALYST also gets the actions, including the Manage pages (`data.upload`, `categories.manage`, `settings.manage`).
- Routes with `:projectId` declare `@RequirePermission(...)` (any of). Endpoints shared by several pages list every page that uses them, e.g. `analytics/competitors` accepts `overview.view` or `competitors.view`. Non-members get 404 (the project is not revealed); members without the permission get 403.
- `GET /projects/:projectId/access` returns `{ role, permissions }`; the frontend uses it to hide menus and show its 403 screen. The backend remains the enforcement point.
- Superadmin management lives under `/admin/*` (`AdminController`): projects, brands, members and their permissions, user roles.

## Areas, private groups, delta ranking, executive summary (Dec 2026)

Deploy: `npm run db:deploy` (migration `20261214090000_areas_executive`; for TiDB by hand see `docs/tidb-migration-2026-12.sql`), then `npm run db:backfill-derived` (fills `isGroup` and the location columns from HASC), then **Settings → Areas → Detect locations** (or `POST /projects/:id/locations/detect` until `done`) to find places in the text of existing mentions.

**Location.** `mentions.province` (HASC-style code) and `mentions.city` come from, in order: a location an analyst set (`PATCH /projects/:id/mentions/:mentionId/location`, `locationSource = 'manual'`, kept by every recompute), Zanroo's HASC (`'hasc'`), or a place named in the title/text (`'text'`, `extra.loc`, written on ingestion by `src/modules/locations/places.ts`). Names that are also ordinary words (malang, serang, padang, kisaran…) only count after a place word ("di", "dari", "area", "kota"…). `GET /projects/:id/analytics/areas` returns located vs unlocated, the source split, area groups and provinces with change vs the previous period, top cities, topics and brand SOV.

**Area master.** Indosat's Circle > Region > Area > MC (734 MCs) lives in `src/modules/locations/tri-areas.ts`, generated from `docs/tri-area-map.xlsx` by `scripts/gen-tri-areas.py` (rerun it when the client sends a new sheet). Area and MC names (without NORTH/BARAT… suffixes) are also place names for the text detector: Cibitung → KAB BEKASI, Serpong → KOTA TANGERANG SELATAN. A name shared by several areas of one region gives the region only (Bekasi → INNER JAKARTA). Without a city the region follows the province (`province-region.ts`), except Jawa Barat, which spans three regions. `mentions.region` / `mentions.area` hold the result; circle follows from region. Filters: `circles=`, `regions=`, `areas=`, `cities=`, `provinces=`, `location=known|unknown`.

**Private groups.** Zanroo channel `facebook_group` is stored as `FACEBOOK` with `extra.group = true` → `mentions.isGroup`. Filter `source=regular|group`, or specific groups with `groups=` (names from `GET /projects/:id/analytics/groups`). Rankings and the executive matrix show groups as their own channel (`FACEBOOK_GROUP`).

**Delta ranking.** `GET /projects/:id/analytics/ranking?dimension=topic|brand|circle|region|area|city|province|channel|keyword|group&compare=wow|mom|yoy&min=3`. Windows end on the filter's last day: wow = last 7 days vs the 7 before; mom = month so far vs the same days of the previous month; yoy = month so far vs the same days a year earlier. Competition ranking (1, 1, 3); `deltaRank = rankPrev − rank` (positive = up); status `up|down|same|new|out`; items under `min` mentions are not ranked; no deltas when the previous window is empty (`enoughHistory = false`).

**Keyword suggestions.** `POST /projects/:id/categories/suggest-keywords` `{ name, zanrooTags, keywords }`: the AI model proposes keywords from sample posts of the topic; each is counted over the project (`matches`, `newMatches` = posts the topic does not catch yet). Without a model, words that stand out in the sample are offered (`source: 'frequency'`).

**Executive summary.** `GET /projects/:id/executive` (headline, brand × channel position: leading / near = ≥ 80% of the leader's share / behind, thread types, main topics, most discussed threads, top areas), `GET …/executive/moments?year=` (own brands vs strongest competitor on owned posts per calendar moment, `executive/moments.ts`), `GET …/executive/prices` (quota + price pairs found in posts, side by side per quota), `GET|POST …/executive/brief` (AI: key messages, what happened, what to do, action plan with owner = one of the placeholder divisions in `executive-brief.service.ts`). Thread type: negative = complaint, asks something = question, positive = praise, else discussion.

**AI visibility ranking.** `GET /projects/:id/geo/ranking?months=1|3`: per model × mode, brands ranked by recommendation rate then mention rate in the latest monthly run, against the monthly run 1 or 3 months earlier (or the closest earlier one); `comparable = false` when the prompt set changed.

**Topic × brand.** `GET …/executive` → `topicByBrand`: share of each brand's mentions per topic, and an engagement index (engagement per mention in the topic ÷ the brand's average; shown from 3 mentions).
