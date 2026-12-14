import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AnalyticsService, metrics } from '../analytics/analytics.service.js';
import type { CountsRow } from '../analytics/analytics.repository.js';
import { LocationsService } from '../locations/locations.service.js';
import {
  FilterResolver,
  type MentionFilterDto,
  periodOf,
  type ResolvedFilter,
  toWibYmd,
} from '../mentions/mention-filter.js';
import { brandExistsSql, mentionSqlWhere } from '../mentions/mention-sql.js';
import { momentsOf } from './moments.js';
import { brandNear, extractOffers } from './prices.js';

const num = (v: unknown) => Number(v ?? 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (part: number, whole: number) =>
  whole ? round1((part / whole) * 100) : 0;
const clip = (s: string | null | undefined, n: number) =>
  (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export type ThreadType = 'complaint' | 'question' | 'discussion' | 'praise';
export type Position = 'leading' | 'near' | 'behind';

/** Channel key used on the executive page: Facebook groups are their own column. */
const CHANNEL_KEY = Prisma.sql`CASE WHEN m.isGroup = 1 THEN 'FACEBOOK_GROUP' ELSE m.channel END`;

/** A brand is "near" the leader of a channel when its share is at least this part of the leader's. */
const NEAR_RATIO = 0.8;
/** Channels with fewer brand mentions than this are not judged. */
const MIN_CHANNEL_MENTIONS = 10;

/**
 * Thread type, from the sentiment label and the wording: a negative post is a complaint, a post that
 * asks something is a question, a positive one is praise, anything else is discussion.
 */
export const THREAD_TYPE_SQL = Prisma.sql`CASE
  WHEN m.sentimentLabel = 'NEGATIVE' THEN 'complaint'
  WHEN CONCAT_WS(' ', m.title, m.content) LIKE '%?%'
    OR REGEXP_LIKE(CONCAT_WS(' ', m.title, m.content), '(^|[^[:alnum:]_])(apa|apakah|gimana|gmn|bagaimana|kenapa|knp|mengapa|kok|berapa|brp|kapan|dimana|tanya|nanya|ada yang tau|ada yg tau|bisa ga|bisa gak|bisakah|how|what|why)($|[^[:alnum:]_])', 'i')
    THEN 'question'
  WHEN m.sentimentLabel = 'POSITIVE' THEN 'praise'
  ELSE 'discussion' END`;

/**
 * Executive summary numbers: position by brand and channel, thread types, main topics, most
 * discussed threads, big moments and prices side by side. Everything follows the dashboard filter;
 * the written part (key messages, action plan) is ExecutiveBriefService.
 */
@Injectable()
export class ExecutiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly filters: FilterResolver,
    private readonly analytics: AnalyticsService,
    private readonly locations: LocationsService,
  ) {}

  async summary(projectId: number, dto: MentionFilterDto) {
    const f = await this.filters.resolve(projectId, dto);
    const [
      overview,
      comp,
      matrix,
      threads,
      topics,
      discussed,
      areas,
      topicBrand,
    ] = await Promise.all([
      this.analytics.overview(projectId, dto),
      this.analytics.competitors(projectId, dto, { includeTrend: false }),
      this.positionMatrix(f),
      this.threadTypes(f),
      this.mainTopics(f),
      this.mostDiscussed(f, 6),
      this.locations.areas(projectId, dto),
      this.topicByBrand(f),
    ]);
    return {
      period: periodOf(f),
      headline: {
        mentions: overview.total,
        mentionsChange: overview.growth.total,
        netSentiment: overview.netSentiment,
        netSentimentChange: overview.growth.netSentiment,
        negativeShare: pct(overview.negative, overview.total),
        engagements: overview.engagements,
        engagementsChange: overview.growth.engagements,
        ownSov: comp.own.sov,
        ownMentions: comp.own.total,
        ownNetSentiment: comp.own.netSentiment,
      },
      matrix,
      threadTypes: threads,
      mainTopics: topics,
      mostDiscussed: discussed,
      topicByBrand: topicBrand,
      areas: {
        located: areas.located,
        locatedShare: areas.locatedShare,
        top: [...areas.regions]
          .sort((a, b) => b.total - a.total)
          .slice(0, 5)
          .map((a) => ({
            name: a.name,
            total: a.total,
            netSentiment: a.netSentiment,
            change: a.change,
          })),
      },
    };
  }

  /** Share of brand mentions per channel, and where each brand leads, is near the leader, or trails. */
  async positionMatrix(f: ResolvedFilter) {
    const rows = await this.prisma.$queryRaw<
      (CountsRow & {
        brandId: number;
        name: string;
        isOwn: unknown;
        channel: string;
        engagements: unknown;
      })[]
    >`
      SELECT mb.brandId AS brandId, b.name AS name, b.isOwn AS isOwn, ${CHANNEL_KEY} AS channel,
             COUNT(*) AS total,
             CAST(SUM(m.sentimentLabel = 'POSITIVE') AS SIGNED) AS positive,
             CAST(SUM(m.sentimentLabel = 'NEUTRAL') AS SIGNED) AS neutral,
             CAST(SUM(m.sentimentLabel = 'NEGATIVE') AS SIGNED) AS negative,
             CAST(SUM(m.engagements) AS SIGNED) AS engagements
      FROM mention_brands mb
      JOIN mentions m ON m.id = mb.mentionId
      JOIN brands b ON b.id = mb.brandId
      WHERE ${mentionSqlWhere(f)}
        ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
      GROUP BY mb.brandId, b.name, b.isOwn, ${CHANNEL_KEY}`;

    const channelTotals = new Map<string, number>();
    for (const r of rows)
      channelTotals.set(
        r.channel,
        (channelTotals.get(r.channel) ?? 0) + num(r.total),
      );
    const channels = [...channelTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([channel, total]) => ({
        channel,
        total,
        measured: total >= MIN_CHANNEL_MENTIONS,
      }));

    const leaderShare = new Map<string, number>();
    for (const c of channels) {
      const max = Math.max(
        ...rows.filter((r) => r.channel === c.channel).map((r) => num(r.total)),
      );
      leaderShare.set(c.channel, pct(max, c.total));
    }

    const brandIds = [...new Set(rows.map((r) => num(r.brandId)))];
    const brands = brandIds
      .map((id) => {
        const mine = rows.filter((r) => num(r.brandId) === id);
        const first = mine[0];
        const cells = channels.map((c) => {
          const r = mine.find((x) => x.channel === c.channel);
          const share = pct(num(r?.total), c.total);
          const lead = leaderShare.get(c.channel) ?? 0;
          const position: Position | null = !c.measured
            ? null
            : share >= lead && share > 0
              ? 'leading'
              : share >= lead * NEAR_RATIO
                ? 'near'
                : 'behind';
          return {
            channel: c.channel,
            mentions: num(r?.total),
            share,
            netSentiment: r
              ? metrics(r, f.nssIncludeNeutral).netSentiment
              : null,
            position,
          };
        });
        const measured = cells.filter((c) => c.position);
        const total = mine.reduce((s, r) => s + num(r.total), 0);
        return {
          brandId: id,
          name: first.name,
          isOwn: !!Number(first.isOwn),
          total,
          cells,
          leading: measured.filter((c) => c.position === 'leading').length,
          near: measured.filter((c) => c.position === 'near').length,
          behind: measured.filter((c) => c.position === 'behind').length,
          measured: measured.length,
          groupThreads:
            cells.find((c) => c.channel === 'FACEBOOK_GROUP')?.mentions ?? 0,
        };
      })
      .sort((a, b) => Number(b.isOwn) - Number(a.isOwn) || b.total - a.total);

    return {
      channels,
      brands,
      nearRatio: NEAR_RATIO,
      minChannelMentions: MIN_CHANNEL_MENTIONS,
    };
  }

  /**
   * Topic x brand: what share of each brand's mentions is about each topic, and how well that topic
   * engages for the brand (engagement per mention in the topic ÷ the brand's own average; 1.0× = usual).
   */
  async topicByBrand(f: ResolvedFilter) {
    const [cells, totals] = await Promise.all([
      this.prisma.$queryRaw<
        {
          categoryId: number;
          name: string;
          brandId: number;
          total: unknown;
          engagements: unknown;
        }[]
      >`
        SELECT c.id AS categoryId, c.name AS name, mb.brandId AS brandId, COUNT(*) AS total,
               CAST(SUM(m.engagements) AS SIGNED) AS engagements
        FROM mention_categories mc
        JOIN mentions m ON m.id = mc.mentionId
        JOIN categories c ON c.id = mc.categoryId
        JOIN mention_brands mb ON mb.mentionId = m.id
        WHERE ${mentionSqlWhere(f)}
          ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
        GROUP BY c.id, c.name, mb.brandId`,
      this.prisma.$queryRaw<
        {
          brandId: number;
          name: string;
          isOwn: unknown;
          total: unknown;
          engagements: unknown;
        }[]
      >`
        SELECT b.id AS brandId, b.name AS name, b.isOwn AS isOwn, COUNT(*) AS total,
               CAST(SUM(m.engagements) AS SIGNED) AS engagements
        FROM mention_brands mb
        JOIN mentions m ON m.id = mb.mentionId
        JOIN brands b ON b.id = mb.brandId
        WHERE ${mentionSqlWhere(f)}
          ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
        GROUP BY b.id, b.name, b.isOwn`,
    ]);
    const brands = totals
      .map((b) => ({
        brandId: num(b.brandId),
        name: b.name,
        isOwn: !!Number(b.isOwn),
        total: num(b.total),
        avg: num(b.total) ? num(b.engagements) / num(b.total) : 0,
      }))
      .sort((a, b) => Number(b.isOwn) - Number(a.isOwn) || b.total - a.total);
    const byId = new Map(brands.map((b) => [b.brandId, b]));
    const topicNames = new Map(cells.map((c) => [num(c.categoryId), c.name]));
    const topics = [...topicNames.entries()]
      .map(([id, name]) => {
        const mine = cells.filter((c) => num(c.categoryId) === id);
        return {
          categoryId: id,
          name,
          total: mine.reduce((s, c) => s + num(c.total), 0),
          cells: Object.fromEntries(
            mine.map((c) => {
              const b = byId.get(num(c.brandId))!;
              const n = num(c.total);
              const per = n ? num(c.engagements) / n : 0;
              return [
                num(c.brandId),
                {
                  mentions: n,
                  share: pct(n, b.total),
                  // Only meaningful with a few mentions and some engagement.
                  index: n >= 3 && b.avg > 0 ? round2(per / b.avg) : null,
                },
              ];
            }),
          ),
        };
      })
      .sort((a, b) => b.total - a.total);
    return {
      brands: brands.map(({ avg: _a, ...b }) => b),
      topics,
    };
  }

  /** Complaint / question / discussion / praise, for all mentions and for mentions of own brands. */
  async threadTypes(f: ResolvedFilter) {
    const rows = await this.prisma.$queryRaw<
      { type: ThreadType; total: unknown; own: unknown }[]
    >`
      SELECT t.type, COUNT(*) AS total, CAST(SUM(t.own) AS SIGNED) AS own
      FROM (
        SELECT ${THREAD_TYPE_SQL} AS type,
               EXISTS (SELECT 1 FROM mention_brands mb JOIN brands b ON b.id = mb.brandId
                       WHERE mb.mentionId = m.id AND b.isOwn = 1) AS own
        FROM mentions m
        WHERE ${mentionSqlWhere(f)} ${brandExistsSql(f)}
      ) t
      GROUP BY t.type`;
    const order: ThreadType[] = [
      'complaint',
      'question',
      'discussion',
      'praise',
    ];
    const total = rows.reduce((s, r) => s + num(r.total), 0);
    const own = rows.reduce((s, r) => s + num(r.own), 0);
    return {
      total,
      own,
      types: order.map((type) => {
        const r = rows.find((x) => x.type === type);
        return {
          type,
          total: num(r?.total),
          share: pct(num(r?.total), total),
          own: num(r?.own),
          ownShare: pct(num(r?.own), own),
        };
      }),
    };
  }

  private async mainTopics(f: ResolvedFilter) {
    const rows = await this.prisma.$queryRaw<
      (CountsRow & { id: number; name: string; color: string | null })[]
    >`
      SELECT c.id AS id, c.name AS name, c.color AS color, COUNT(*) AS total,
             CAST(SUM(m.sentimentLabel = 'POSITIVE') AS SIGNED) AS positive,
             CAST(SUM(m.sentimentLabel = 'NEUTRAL') AS SIGNED) AS neutral,
             CAST(SUM(m.sentimentLabel = 'NEGATIVE') AS SIGNED) AS negative
      FROM mention_categories mc
      JOIN mentions m ON m.id = mc.mentionId
      JOIN categories c ON c.id = mc.categoryId
      WHERE ${mentionSqlWhere(f)} ${brandExistsSql(f)}
      GROUP BY c.id, c.name, c.color
      ORDER BY total DESC
      LIMIT 6`;
    return rows.map((r) => ({
      categoryId: num(r.id),
      name: r.name,
      color: r.color,
      ...metrics(r, f.nssIncludeNeutral),
    }));
  }

  /** Threads with the most comments; posts naming an own brand first. */
  async mostDiscussed(f: ResolvedFilter, limit: number) {
    const rows = await this.prisma.$queryRaw<
      {
        id: number;
        title: string | null;
        content: string | null;
        url: string | null;
        channel: string;
        isGroup: unknown;
        publishedAt: Date;
        comments: unknown;
        engagements: unknown;
        sentimentLabel: string;
        type: ThreadType;
        own: unknown;
        where: string | null;
      }[]
    >`
      SELECT m.id, m.title, LEFT(m.content, 400) AS content, m.url, m.channel, m.isGroup, m.publishedAt,
             m.comments, m.engagements, m.sentimentLabel, ${THREAD_TYPE_SQL} AS type,
             EXISTS (SELECT 1 FROM mention_brands mb JOIN brands b ON b.id = mb.brandId
                     WHERE mb.mentionId = m.id AND b.isOwn = 1) AS own,
             JSON_UNQUOTE(JSON_EXTRACT(m.extra, '$.where')) AS \`where\`
      FROM mentions m
      WHERE ${mentionSqlWhere(f)} ${brandExistsSql(f)} AND m.comments > 0
        AND (m.postType IS NULL OR m.postType NOT IN ('Commented', 'Replied'))
      ORDER BY (own AND m.comments >= 3) DESC, m.comments DESC, m.engagements DESC
      LIMIT ${limit}`;
    const ids = rows.map((r) => num(r.id));
    const brands = ids.length
      ? await this.prisma.mentionBrand.findMany({
          where: { mentionId: { in: ids } },
          select: {
            mentionId: true,
            brand: { select: { name: true, isOwn: true } },
          },
        })
      : [];
    return rows.map((r) => ({
      id: num(r.id),
      title: clip(r.title || r.content, 140),
      text: clip(r.content, 280),
      url: r.url,
      channel: Number(r.isGroup) ? 'FACEBOOK_GROUP' : r.channel,
      where: r.where,
      date: toWibYmd(new Date(r.publishedAt)),
      comments: num(r.comments),
      engagements: num(r.engagements),
      sentiment: r.sentimentLabel,
      type: r.type,
      ownBrand: !!Number(r.own),
      brands: brands
        .filter((b) => b.mentionId === num(r.id))
        .map((b) => ({ name: b.brand.name, isOwn: b.brand.isOwn })),
    }));
  }

  /**
   * Big moments of one calendar year: per moment, own brands against the strongest competitor on
   * their own accounts' posts (owned media: posts, engagement share, reaction vs usual), plus share
   * of all conversation. Follows the channel / source filter, not the dates.
   */
  async bigMoments(projectId: number, dto: MentionFilterDto, year?: number) {
    const f = await this.filters.resolve(projectId, dto);
    const y =
      year ?? Number(toWibYmd(new Date(f.to.getTime() - 1)).slice(0, 4));
    const yearF: ResolvedFilter = {
      ...f,
      from: new Date(`${y}-01-01T00:00:00+07:00`),
      to: new Date(`${y + 1}-01-01T00:00:00+07:00`),
    };
    const [coverage] = await this.prisma.$queryRaw<
      { first: Date | null; last: Date | null }[]
    >`
      SELECT MIN(m.publishedAt) AS first, MAX(m.publishedAt) AS last
      FROM mentions m WHERE m.projectId = ${projectId}`;

    // Usual engagement per owned post of each brand over the year, for the reaction multiple.
    const usual = await this.ownedByBrand(yearF);
    const usualPer = new Map(
      usual.map((u) => [u.brandId, u.posts ? u.engagements / u.posts : 0]),
    );

    const moments = await Promise.all(
      momentsOf(y).map(async (mo) => {
        const mf: ResolvedFilter = {
          ...f,
          from: new Date(`${mo.from}T00:00:00+07:00`),
          to: new Date(
            new Date(`${mo.to}T00:00:00+07:00`).getTime() + 86_400_000,
          ),
        };
        const inData =
          !!coverage?.first &&
          !!coverage.last &&
          mf.to > new Date(coverage.first) &&
          mf.from <= new Date(coverage.last);
        if (!inData)
          return {
            ...mo,
            result: 'no-data' as const,
            own: null,
            competitor: null,
            conversation: null,
          };
        const [owned, buzz] = await Promise.all([
          this.ownedByBrand(mf),
          this.buzzByBrand(mf),
        ]);
        const totalEng = owned.reduce((s, b) => s + b.engagements, 0);
        const totalPosts = owned.reduce((s, b) => s + b.posts, 0);
        const ownRows = owned.filter((b) => b.isOwn);
        const ownPosts = ownRows.reduce((s, b) => s + b.posts, 0);
        const ownEng = ownRows.reduce((s, b) => s + b.engagements, 0);
        const ownUsual =
          ownRows.reduce(
            (s, b) => s + (usualPer.get(b.brandId) ?? 0) * b.posts,
            0,
          ) / Math.max(ownPosts, 1);
        const strongest = owned
          .filter((b) => !b.isOwn && b.posts > 0)
          .sort(
            (a, b) => b.engagements - a.engagements || b.posts - a.posts,
          )[0];
        const share = (eng: number, posts: number) =>
          totalEng ? pct(eng, totalEng) : pct(posts, totalPosts);
        const ownShare = share(ownEng, ownPosts);
        const compShare = strongest
          ? share(strongest.engagements, strongest.posts)
          : 0;
        const buzzTotal = buzz.reduce((s, b) => s + b.total, 0);
        const ownBuzz = buzz
          .filter((b) => b.isOwn)
          .reduce((s, b) => s + b.total, 0);
        const topBuzz = buzz
          .filter((b) => !b.isOwn)
          .sort((a, b) => b.total - a.total)[0];
        const result = !totalPosts
          ? ('no-posts' as const)
          : !ownPosts
            ? ('absent' as const)
            : !strongest || ownShare >= compShare
              ? ('won' as const)
              : ('lost' as const);
        return {
          ...mo,
          result,
          own: {
            posts: ownPosts,
            engagements: ownEng,
            share: ownShare,
            reaction:
              ownPosts && ownUsual
                ? round2(ownEng / ownPosts / ownUsual)
                : null,
          },
          competitor: strongest
            ? { name: strongest.name, posts: strongest.posts, share: compShare }
            : null,
          conversation: {
            total: buzzTotal,
            ownSov: pct(ownBuzz, buzzTotal),
            leader: topBuzz
              ? { name: topBuzz.name, sov: pct(topBuzz.total, buzzTotal) }
              : null,
          },
        };
      }),
    );
    return {
      year: y,
      dataFrom: coverage?.first ? toWibYmd(new Date(coverage.first)) : null,
      dataTo: coverage?.last ? toWibYmd(new Date(coverage.last)) : null,
      moments,
    };
  }

  /** Posts by brand accounts (owned media) per brand, with their engagement. */
  private async ownedByBrand(f: ResolvedFilter) {
    const rows = await this.prisma.$queryRaw<
      {
        brandId: number;
        name: string;
        isOwn: unknown;
        posts: unknown;
        engagements: unknown;
      }[]
    >`
      SELECT b.id AS brandId, b.name AS name, b.isOwn AS isOwn, COUNT(*) AS posts,
             CAST(SUM(m.engagements) AS SIGNED) AS engagements
      FROM mention_brands mb
      JOIN mentions m ON m.id = mb.mentionId
      JOIN brands b ON b.id = mb.brandId
      WHERE ${mentionSqlWhere({ ...f, voice: 'owned' })}
      GROUP BY b.id, b.name, b.isOwn`;
    return rows.map((r) => ({
      brandId: num(r.brandId),
      name: r.name,
      isOwn: !!Number(r.isOwn),
      posts: num(r.posts),
      engagements: num(r.engagements),
    }));
  }

  private async buzzByBrand(f: ResolvedFilter) {
    const rows = await this.prisma.$queryRaw<
      { name: string; isOwn: unknown; total: unknown }[]
    >`
      SELECT b.name AS name, b.isOwn AS isOwn, COUNT(*) AS total
      FROM mention_brands mb
      JOIN mentions m ON m.id = mb.mentionId
      JOIN brands b ON b.id = mb.brandId
      WHERE ${mentionSqlWhere(f)}
      GROUP BY b.name, b.isOwn`;
    return rows.map((r) => ({
      name: r.name,
      isOwn: !!Number(r.isOwn),
      total: num(r.total),
    }));
  }

  /**
   * Package prices named in posts, side by side per quota: what brands advertise on their own accounts
   * and what sellers and users quote (e.g. resellers in groups). Each offer links to its post.
   */
  async prices(projectId: number, dto: MentionFilterDto) {
    const f = await this.filters.resolve(projectId, dto);
    const [brandRows, posts] = await Promise.all([
      this.prisma.brand.findMany({
        where: { projectId },
        select: { id: true, name: true, isOwn: true, aliases: true },
      }),
      this.prisma.$queryRaw<
        {
          id: number;
          text: string | null;
          url: string | null;
          isOwned: unknown;
          channel: string;
          publishedAt: Date;
        }[]
      >`
        SELECT m.id, LEFT(CONCAT_WS(' ', m.title, m.content), 3000) AS text, m.url, m.isOwned, m.channel, m.publishedAt
        FROM mentions m
        WHERE ${mentionSqlWhere(f)} ${brandExistsSql(f)}
          AND REGEXP_LIKE(CONCAT_WS(' ', m.title, m.content), '[0-9][[:space:]]*(gb|giga)', 'i')
        ORDER BY m.isOwned DESC, m.engagements DESC
        LIMIT 3000`,
    ]);
    const names = brandRows.map((b) => ({
      brandId: b.id,
      names: [
        b.name.toLowerCase(),
        ...(Array.isArray(b.aliases) ? b.aliases : [])
          .map((a) => String(a).toLowerCase())
          .filter((a) => !a.startsWith('#') && a.length >= 2 && a.length <= 30),
      ],
    }));
    // Product names people use for a brand that are not Zanroo keywords.
    const extra: Record<string, string[]> = {
      indosat: ['im3', 'ime3', 'isat', 'indosat', 'indoosat'],
      tri: ['tri', '3id', 'tree', 'three'],
      xl: ['xl', 'xtra combo'],
      axis: ['axis', 'bronet'],
      telkomsel: ['telkomsel', 'tsel', 'simpati', 'byu', 'by.u'],
      smartfren: ['smartfren', 'smarfren'],
    };
    for (const n of names) {
      const brand = brandRows.find((b) => b.id === n.brandId)!;
      n.names.push(...(extra[brand.name.toLowerCase()] ?? []));
    }
    const brandById = new Map(brandRows.map((b) => [b.id, b]));
    const linked = await this.prisma.mentionBrand.findMany({
      where: { mentionId: { in: posts.map((p) => num(p.id)) } },
      select: { mentionId: true, brandId: true },
    });

    type O = {
      brandId: number;
      quotaGb: number;
      days: number | null;
      price: number;
      mentionId: number;
      url: string | null;
      source: 'owned' | 'earned';
      date: string;
    };
    const offers: O[] = [];
    for (const p of posts) {
      const found = extractOffers(p.text);
      if (!found.length) continue;
      const links = linked
        .filter((l) => l.mentionId === num(p.id))
        .map((l) => l.brandId);
      const brandId =
        brandNear(p.text ?? '', names) ??
        (links.length === 1 ? links[0] : null);
      if (!brandId) continue;
      for (const o of found)
        offers.push({
          brandId,
          ...o,
          mentionId: num(p.id),
          url: p.url,
          source: Number(p.isOwned) ? 'owned' : 'earned',
          date: toWibYmd(new Date(p.publishedAt)),
        });
    }

    // Same quota (and validity when known) side by side; cheapest offer per brand, owned first.
    const key = (o: O) => `${o.quotaGb}|${o.days ?? ''}`;
    const groups = new Map<string, O[]>();
    for (const o of offers)
      groups.set(key(o), [...(groups.get(key(o)) ?? []), o]);
    const rows = [...groups.values()]
      .map((list) => {
        const byBrand = new Map<number, O>();
        for (const o of list) {
          const cur = byBrand.get(o.brandId);
          const better =
            !cur ||
            (o.source === 'owned' && cur.source !== 'owned') ||
            (o.source === cur.source && o.price < cur.price);
          if (better) byBrand.set(o.brandId, o);
        }
        const items = [...byBrand.values()]
          .map((o) => ({
            brand: brandById.get(o.brandId)!.name,
            isOwn: brandById.get(o.brandId)!.isOwn,
            price: o.price,
            pricePerGb: Math.round(o.price / o.quotaGb),
            source: o.source,
            mentionId: o.mentionId,
            url: o.url,
            date: o.date,
          }))
          .sort(
            (a, b) => Number(b.isOwn) - Number(a.isOwn) || a.price - b.price,
          );
        const own = items.filter((i) => i.isOwn);
        const comp = items.filter((i) => !i.isOwn);
        const cheapestComp = comp.sort((a, b) => a.price - b.price)[0];
        const cheapestOwn = [...own].sort((a, b) => a.price - b.price)[0];
        const verdict =
          !cheapestOwn || !cheapestComp
            ? null
            : cheapestOwn.price === cheapestComp.price
              ? ('same' as const)
              : cheapestOwn.price < cheapestComp.price
                ? ('own-cheaper' as const)
                : ('competitor-cheaper' as const);
        return {
          quotaGb: list[0].quotaGb,
          days: list[0].days,
          offers: items,
          mentions: list.length,
          compared: items.length >= 2,
          verdict,
        };
      })
      .sort(
        (a, b) =>
          b.offers.length - a.offers.length ||
          b.mentions - a.mentions ||
          a.quotaGb - b.quotaGb,
      )
      // Side by side first; single-brand offers fill the list when few posts compare.
      .slice(0, 8);
    return {
      period: periodOf(f),
      postsRead: posts.length,
      offersFound: offers.length,
      rows,
    };
  }
}
