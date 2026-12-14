import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  FilterResolver,
  type MentionFilterDto,
  periodOf,
  type ResolvedFilter,
  toWibYmd,
} from '../mentions/mention-filter.js';
import { brandExistsSql, mentionSqlWhere } from '../mentions/mention-sql.js';
import { CIRCLE_OF_REGION, provinceName } from '../locations/areas.js';
import { metrics } from './analytics.service.js';

export const RANK_DIMENSIONS = [
  'topic',
  'brand',
  'circle',
  'region',
  'area',
  'city',
  'province',
  'channel',
  'keyword',
  'group',
] as const;
export type RankDimension = (typeof RANK_DIMENSIONS)[number];
export const RANK_COMPARES = ['wow', 'mom', 'yoy'] as const;
export type RankCompare = (typeof RANK_COMPARES)[number];

export type RankStatus = 'up' | 'down' | 'same' | 'new' | 'out';

interface Counts {
  key: string;
  label: string;
  total: number;
  positive: number;
  neutral: number;
  negative: number;
}

const DAY_MS = 86_400_000;
const num = (v: unknown) => Number(v ?? 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const wibStart = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based

/** Same day-of-month `months` earlier (clamped: 31 Mar - 1 month = 28/29 Feb), as a WIB day start. */
function shiftMonths(ymd: string, months: number): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return wibStart(`${ny}-${pad(nm)}-${pad(nd)}`);
}

/**
 * The two windows a comparison uses, ending on the filter's last day (`f.to` exclusive):
 * - wow: the last 7 days vs the 7 days before
 * - mom: this month so far vs the same days of the previous month
 * - yoy: this month so far vs the same days one year earlier
 */
export function compareWindows(to: Date, compare: RankCompare) {
  const lastDay = toWibYmd(addDays(to, -1));
  if (compare === 'wow') {
    const from = addDays(to, -7);
    return {
      current: { from, to },
      previous: { from: addDays(from, -7), to: from },
    };
  }
  const monthStart = `${lastDay.slice(0, 8)}01`;
  const from = wibStart(monthStart);
  const back = compare === 'mom' ? -1 : -12;
  const pFrom = shiftMonths(monthStart, back);
  // End of the previous window: the same day-of-month as lastDay, clamped to that month.
  const pTo = addDays(shiftMonths(lastDay, back), 1);
  return { current: { from, to }, previous: { from: pFrom, to: pTo } };
}

/** Competition ranking (1, 1, 3) by volume, highest first. */
export function rankOf<T extends { total: number }>(rows: T[]): Map<T, number> {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const out = new Map<T, number>();
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    out.set(r, prev && prev.total === r.total ? out.get(prev)! : i + 1);
  });
  return out;
}

/**
 * Delta ranking: how each topic, brand, area, channel, keyword or group moved in the ranking
 * between two windows (week on week, month on month, year on year), with the change in volume.
 */
@Injectable()
export class RankingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly filters: FilterResolver,
  ) {}

  async ranking(
    projectId: number,
    dto: MentionFilterDto,
    opts: {
      dimension: RankDimension;
      compare: RankCompare;
      minMentions: number;
    },
  ) {
    const f = await this.filters.resolve(projectId, dto);
    const w = compareWindows(f.to, opts.compare);
    const cur: ResolvedFilter = { ...f, ...w.current };
    const prev: ResolvedFilter = { ...f, ...w.previous };
    const [now, before] = await Promise.all([
      this.counts(projectId, cur, opts.dimension),
      this.counts(projectId, prev, opts.dimension),
    ]);

    const min = opts.minMentions;
    const ranked = (rows: Counts[]) => {
      const eligible = rows.filter((r) => r.total >= min);
      const ranks = rankOf(eligible);
      return new Map(
        eligible.map((r) => [r.key, { row: r, rank: ranks.get(r)! }]),
      );
    };
    const nowRank = ranked(now);
    const prevRank = ranked(before);
    const prevAll = new Map(before.map((r) => [r.key, r]));
    const previousTotal = before.reduce((s, r) => s + r.total, 0);
    const enoughHistory = previousTotal > 0;

    const items = [...nowRank.values()]
      .map(({ row, rank }) => {
        const p = prevRank.get(row.key);
        const pRow = prevAll.get(row.key);
        const countPrev = pRow?.total ?? 0;
        const status: RankStatus | null = !enoughHistory
          ? null
          : !p
            ? 'new'
            : p.rank > rank
              ? 'up'
              : p.rank < rank
                ? 'down'
                : 'same';
        return {
          key: row.key,
          label: row.label,
          ...metrics(row, f.nssIncludeNeutral),
          countPrev,
          rank,
          rankPrev: p?.rank ?? null,
          deltaRank: p ? p.rank - rank : null,
          deltaPct: countPrev
            ? round1(((row.total - countPrev) / countPrev) * 100)
            : null,
          status,
        };
      })
      .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));

    // Ranked before, not any more (below the minimum or gone).
    const dropped = enoughHistory
      ? [...prevRank.values()]
          .filter(({ row }) => !nowRank.has(row.key))
          .map(({ row, rank }) => {
            const nowRow = now.find((r) => r.key === row.key);
            const count = nowRow?.total ?? 0;
            return {
              key: row.key,
              label: row.label,
              total: count,
              countPrev: row.total,
              rankPrev: rank,
              deltaPct: round1(((count - row.total) / row.total) * 100),
              status: 'out' as const,
            };
          })
          .sort((a, b) => a.rankPrev - b.rankPrev)
      : [];

    return {
      dimension: opts.dimension,
      compare: opts.compare,
      minMentions: min,
      period: { current: periodOf(cur), previous: periodOf(prev) },
      total: now.reduce((s, r) => s + r.total, 0),
      previousTotal,
      /** false when the previous window has no data: deltas are not shown. */
      enoughHistory,
      items,
      dropped,
    };
  }

  /** Private groups in the project (all time), most active first, for the group filter. */
  async groups(projectId: number) {
    const rows = await this.prisma.$queryRaw<
      { name: string | null; total: unknown; last: Date }[]
    >`
      SELECT LEFT(JSON_UNQUOTE(JSON_EXTRACT(m.extra, '$.where')), 190) AS name, COUNT(*) AS total,
             MAX(m.publishedAt) AS last
      FROM mentions m
      WHERE m.projectId = ${projectId} AND m.isGroup = 1
      GROUP BY LEFT(JSON_UNQUOTE(JSON_EXTRACT(m.extra, '$.where')), 190)
      ORDER BY total DESC
      LIMIT 200`;
    return rows
      .filter((r) => r.name)
      .map((r) => ({
        name: r.name!,
        total: num(r.total),
        lastPost: toWibYmd(new Date(r.last)),
      }));
  }

  /** Volume and sentiment per dimension value in one window. */
  private async counts(
    projectId: number,
    f: ResolvedFilter,
    dim: RankDimension,
  ): Promise<Counts[]> {
    const where = Prisma.sql`${mentionSqlWhere(f)}`;
    const brandExists = brandExistsSql(f);
    const C = Prisma.sql`COUNT(*) AS total,
      CAST(SUM(m.sentimentLabel = 'POSITIVE') AS SIGNED) AS positive,
      CAST(SUM(m.sentimentLabel = 'NEUTRAL') AS SIGNED) AS neutral,
      CAST(SUM(m.sentimentLabel = 'NEGATIVE') AS SIGNED) AS negative`;
    type Raw = {
      k: unknown;
      label?: unknown;
      total: unknown;
      positive: unknown;
      neutral: unknown;
      negative: unknown;
    };
    let rows: Raw[];
    switch (dim) {
      case 'topic':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT c.id AS k, c.name AS label, ${C}
          FROM mention_categories mc
          JOIN mentions m ON m.id = mc.mentionId
          JOIN categories c ON c.id = mc.categoryId
          WHERE ${where} ${brandExists}
          GROUP BY c.id, c.name`;
        break;
      case 'brand':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT b.id AS k, b.name AS label, ${C}
          FROM mention_brands mb
          JOIN mentions m ON m.id = mb.mentionId
          JOIN brands b ON b.id = mb.brandId
          WHERE ${where} ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
          GROUP BY b.id, b.name`;
        break;
      case 'channel':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT CASE WHEN m.isGroup = 1 THEN 'FACEBOOK_GROUP' ELSE m.channel END AS k, ${C}
          FROM mentions m WHERE ${where} ${brandExists}
          GROUP BY CASE WHEN m.isGroup = 1 THEN 'FACEBOOK_GROUP' ELSE m.channel END`;
        break;
      case 'keyword':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT mk.keyword AS k, MAX(mk.label) AS label, ${C}
          FROM mention_keywords mk
          JOIN mentions m ON m.id = mk.mentionId
          WHERE mk.projectId = ${projectId} AND ${where} ${brandExists}
          GROUP BY mk.keyword`;
        break;
      case 'group':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT LEFT(JSON_UNQUOTE(JSON_EXTRACT(m.extra, '$.where')), 190) AS k, ${C}
          FROM mentions m WHERE ${where} ${brandExists} AND m.isGroup = 1
          GROUP BY LEFT(JSON_UNQUOTE(JSON_EXTRACT(m.extra, '$.where')), 190)`;
        break;
      case 'circle':
      case 'region': {
        const raw = await this.prisma.$queryRaw<Raw[]>`
          SELECT m.region AS k, ${C}
          FROM mentions m WHERE ${where} ${brandExists} AND m.region IS NOT NULL
          GROUP BY m.region`;
        rows =
          dim === 'region'
            ? raw
            : raw.map((r) => ({
                ...r,
                k: CIRCLE_OF_REGION.get(String(r.k)) ?? r.k,
              }));
        break;
      }
      case 'area':
      case 'city':
        rows = await this.prisma.$queryRaw<Raw[]>`
          SELECT ${dim === 'area' ? Prisma.sql`m.area` : Prisma.sql`m.city`} AS k, ${C}
          FROM mentions m WHERE ${where} ${brandExists}
          GROUP BY ${dim === 'area' ? Prisma.sql`m.area` : Prisma.sql`m.city`}`;
        break;
      default: {
        // province: group codes into province names (Zanroo uses older codes too)
        const raw = await this.prisma.$queryRaw<Raw[]>`
          SELECT m.province AS k, ${C}
          FROM mentions m WHERE ${where} ${brandExists} AND m.province IS NOT NULL
          GROUP BY m.province`;
        rows = raw.map((r) => ({
          ...r,
          k: provinceName(String(r.k)) ?? String(r.k),
        }));
      }
    }
    const merged = new Map<string, Counts>();
    for (const r of rows) {
      if (r.k === null || r.k === undefined || r.k === '') continue;
      const key = String(r.k);
      const c = merged.get(key) ?? {
        key,
        label: String(r.label ?? r.k),
        total: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
      };
      c.total += num(r.total);
      c.positive += num(r.positive);
      c.neutral += num(r.neutral);
      c.negative += num(r.negative);
      merged.set(key, c);
    }
    return [...merged.values()];
  }
}
