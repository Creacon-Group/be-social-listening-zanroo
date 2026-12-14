import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { metrics } from '../analytics/analytics.service.js';
import type { CountsRow } from '../analytics/analytics.repository.js';
import {
  FilterResolver,
  type MentionFilterDto,
  periodOf,
  type ResolvedFilter,
} from '../mentions/mention-filter.js';
import {
  brandExistsSql,
  locationSet,
  mentionSqlWhere,
} from '../mentions/mention-sql.js';
import { locOf } from '../mentions/mention.repository.js';
import {
  AREA_BY_NAME,
  CIRCLE_OF_REGION,
  CIRCLES,
  provinceName,
  REGIONS,
  UNPLACED,
} from './areas.js';
import { citiesByProvince, PROVINCE_CODE, PROVINCE_NAMES } from './places.js';
import { PROVINCE_REGION } from './province-region.js';
import { TRI_AREAS } from './tri-areas.js';

type Level = 'circle' | 'region' | 'area' | 'city';

const num = (v: unknown) => Number(v ?? 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) =>
  whole ? round1((part / whole) * 100) : 0;
const growth = (now: number, before: number) =>
  before ? round1(((now - before) / before) * 100) : null;

const COUNTS = Prisma.sql`COUNT(*) AS total,
  CAST(SUM(m.sentimentLabel = 'POSITIVE') AS SIGNED) AS positive,
  CAST(SUM(m.sentimentLabel = 'NEUTRAL') AS SIGNED) AS neutral,
  CAST(SUM(m.sentimentLabel = 'NEGATIVE') AS SIGNED) AS negative`;

type Row = CountsRow & Record<string, unknown>;

/** Detection over existing rows stops after this long; the page calls again with `afterId`. */
const DETECT_BUDGET_MS = 20_000;
const DETECT_BATCH = 1000;

/**
 * Area deep dive: where mentions come from (Zanroo HASC location, a place named in the post, or
 * a location an analyst set), grouped into provinces and the project's area groups.
 */
@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly filters: FilterResolver,
  ) {}

  /** The client's area master and cities, for pickers. */
  options() {
    return {
      provinces: PROVINCE_NAMES,
      cities: citiesByProvince(),
      circles: CIRCLES,
      regions: REGIONS.map((r) => ({
        name: r,
        circle: CIRCLE_OF_REGION.get(r)!,
      })),
      areas: TRI_AREAS.map((a) => ({
        name: a.area,
        region: a.region,
        circle: a.circle,
        province: a.province,
        mcs: a.mcs.length,
      })),
    };
  }

  /**
   * Area deep dive with the client's area master: circle > region > area > city, each with volume,
   * sentiment, change against the previous period and share of voice per brand.
   */
  async areas(projectId: number, dto: MentionFilterDto) {
    const f = await this.filters.resolve(projectId, dto);
    const span = f.to.getTime() - f.from.getTime();
    const prev: ResolvedFilter = {
      ...f,
      from: new Date(f.from.getTime() - span),
      to: f.from,
    };
    const where = (x: ResolvedFilter) =>
      Prisma.sql`${mentionSqlWhere(x)} ${brandExistsSql(x)}`;
    type Loc = {
      region: string | null;
      area: string | null;
      city: string | null;
      province: string | null;
    };

    const [rows, prevRows, sources, brandRows, topicRows, brands] =
      await Promise.all([
        this.prisma.$queryRaw<(Row & Loc)[]>`
        SELECT m.region, m.area, m.city, m.province, ${COUNTS},
               CAST(SUM(m.engagements) AS SIGNED) AS engagements
        FROM mentions m WHERE ${where(f)}
        GROUP BY m.region, m.area, m.city, m.province`,
        this.prisma.$queryRaw<(Loc & { total: unknown })[]>`
        SELECT m.region, m.area, m.city, m.province, COUNT(*) AS total
        FROM mentions m WHERE ${where(prev)}
        GROUP BY m.region, m.area, m.city, m.province`,
        this.prisma.$queryRaw<{ source: string | null; total: unknown }[]>`
        SELECT m.locationSource AS source, COUNT(*) AS total
        FROM mentions m WHERE ${where(f)}
        GROUP BY m.locationSource`,
        this.prisma.$queryRaw<(Loc & { brandId: number; total: unknown })[]>`
        SELECT m.region, m.area, m.city, m.province, mb.brandId AS brandId, COUNT(*) AS total
        FROM mention_brands mb
        JOIN mentions m ON m.id = mb.mentionId
        WHERE ${mentionSqlWhere(f)} AND (m.region IS NOT NULL OR m.province IS NOT NULL)
          ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
        GROUP BY m.region, m.area, m.city, m.province, mb.brandId`,
        this.prisma.$queryRaw<(Loc & { name: string; total: unknown })[]>`
        SELECT m.region, m.area, NULL AS city, NULL AS province, c.name AS name, COUNT(*) AS total
        FROM mention_categories mc
        JOIN mentions m ON m.id = mc.mentionId
        JOIN categories c ON c.id = mc.categoryId
        WHERE ${where(f)} AND m.region IS NOT NULL
        GROUP BY m.region, m.area, c.name`,
        this.prisma.brand.findMany({
          where: { projectId },
          select: { id: true, name: true, isOwn: true, color: true },
        }),
      ]);

    const mx = (r: CountsRow) => metrics(r, f.nssIncludeNeutral);
    // Province known but no region (Jawa Barat without a city): its own bucket.
    const regionOf = (l: Loc) => l.region ?? (l.province ? UNPLACED : null);
    const keys = (l: Loc) => {
      const region = regionOf(l);
      if (!region) return [];
      const circle = CIRCLE_OF_REGION.get(region) ?? UNPLACED;
      const out: [Level, string, string | null][] = [
        ['circle', circle, null],
        ['region', region, circle],
      ];
      if (l.area) out.push(['area', l.area, region]);
      if (l.city) out.push(['city', l.city, l.area ?? region]);
      return out;
    };
    type Acc = {
      name: string;
      parent: string | null;
      total: number;
      positive: number;
      neutral: number;
      negative: number;
      engagements: number;
      previousTotal: number;
      brands: Map<number, number>;
      topics: Map<string, number>;
    };
    const levels: Record<Level, Map<string, Acc>> = {
      circle: new Map(),
      region: new Map(),
      area: new Map(),
      city: new Map(),
    };
    const acc = (level: Level, name: string, parent: string | null) => {
      const m = levels[level];
      let a = m.get(name);
      if (!a) {
        a = {
          name,
          parent,
          total: 0,
          positive: 0,
          neutral: 0,
          negative: 0,
          engagements: 0,
          previousTotal: 0,
          brands: new Map(),
          topics: new Map(),
        };
        m.set(name, a);
      }
      return a;
    };
    let total = 0;
    let located = 0;
    for (const r of rows) {
      const n = num(r.total);
      total += n;
      const k = keys(r);
      if (k.length) located += n;
      for (const [level, name, parent] of k) {
        const a = acc(level, name, parent);
        a.total += n;
        a.positive += num(r.positive);
        a.neutral += num(r.neutral);
        a.negative += num(r.negative);
        a.engagements += num(r.engagements);
      }
    }
    let previousTotal = 0;
    for (const r of prevRows) {
      previousTotal += num(r.total);
      for (const [level, name, parent] of keys(r))
        acc(level, name, parent).previousTotal += num(r.total);
    }
    for (const r of brandRows)
      for (const [level, name, parent] of keys(r)) {
        const a = acc(level, name, parent);
        a.brands.set(
          num(r.brandId),
          (a.brands.get(num(r.brandId)) ?? 0) + num(r.total),
        );
      }
    for (const r of topicRows)
      for (const [level, name, parent] of keys(r))
        if (level === 'region' || level === 'area') {
          const a = acc(level, name, parent);
          a.topics.set(r.name, (a.topics.get(r.name) ?? 0) + num(r.total));
        }

    const brandInfo = new Map(brands.map((b) => [b.id, b]));
    const view = (a: Acc) => {
      const brandTotal = [...a.brands.values()].reduce((s, x) => s + x, 0);
      return {
        name: a.name,
        parent: a.parent,
        ...mx(a),
        engagements: a.engagements,
        share: pct(a.total, located),
        previousTotal: a.previousTotal,
        change: growth(a.total, a.previousTotal),
        brandMentions: brandTotal,
        sov: Object.fromEntries(
          [...a.brands].map(([id, n]) => [id, pct(n, brandTotal)]),
        ),
        topics: [...a.topics]
          .sort((x, y) => y[1] - x[1])
          .slice(0, 3)
          .map(([name, n]) => ({ name, total: n })),
      };
    };
    const list = (level: Level, order?: string[]) =>
      [...levels[level].values()]
        .filter((a) => a.total > 0 || a.previousTotal > 0)
        .map(view)
        .sort((a, b) =>
          order
            ? (order.indexOf(a.name) + 1 || 99) -
              (order.indexOf(b.name) + 1 || 99)
            : b.total - a.total,
        );
    const presentBrands = [...new Set(brandRows.map((b) => num(b.brandId)))]
      .map((id) => brandInfo.get(id))
      .filter((b) => !!b)
      .sort(
        (a, b) =>
          Number(b!.isOwn) - Number(a!.isOwn) || a!.name.localeCompare(b!.name),
      )
      .map((b) => ({
        brandId: b!.id,
        name: b!.name,
        isOwn: b!.isOwn,
        color: b!.color,
      }));

    const bySource = Object.fromEntries(
      sources.map((s) => [s.source ?? 'unknown', num(s.total)]),
    );
    return {
      period: periodOf(f),
      total,
      located,
      unlocated: total - located,
      locatedShare: pct(located, total),
      previousTotal,
      sources: {
        hasc: bySource.hasc ?? 0,
        text: bySource.text ?? 0,
        manual: bySource.manual ?? 0,
        unknown: bySource.unknown ?? 0,
      },
      brands: presentBrands,
      circles: list('circle', CIRCLES),
      regions: list('region', REGIONS),
      areas: list('area'),
      cities: list('city').slice(0, 50),
    };
  }

  /**
   * Set a mention's location by hand (province name + optional city), or clear the manual
   * location so the automatic one (Zanroo / text) applies again.
   */
  async setMentionLocation(
    projectId: number,
    mentionId: number,
    input: {
      area?: string | null;
      province?: string | null;
      city?: string | null;
    },
  ) {
    const row = await this.prisma.mention.findFirst({
      where: { id: mentionId, projectId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Mention not found');
    if (!input.area && !input.province) {
      // Back to automatic: clear the manual flag and recompute from HASC / text.
      await this.prisma.$executeRaw`
        UPDATE mentions m SET m.locationSource = NULL WHERE m.id = ${mentionId}`;
      await this.prisma.$executeRaw`
        UPDATE mentions m SET ${locationSet()} WHERE m.id = ${mentionId}`;
      return this.mentionLocation(mentionId);
    }
    const area = input.area ? AREA_BY_NAME.get(input.area) : undefined;
    if (input.area && !area)
      throw new BadRequestException(`Unknown area: ${input.area}`);
    const prov = input.province ?? area?.province ?? null;
    const code = prov ? PROVINCE_CODE[prov] : null;
    if (prov && !code)
      throw new BadRequestException(`Unknown province: ${prov}`);
    await this.prisma.mention.update({
      where: { id: mentionId },
      data: {
        province: code,
        city: input.city?.trim().slice(0, 80) || null,
        region: area?.region ?? (prov ? (PROVINCE_REGION[prov] ?? null) : null),
        area: area?.area ?? null,
        locationSource: 'manual',
      },
    });
    return this.mentionLocation(mentionId);
  }

  async mentionLocation(mentionId: number) {
    const m = await this.prisma.mention.findUniqueOrThrow({
      where: { id: mentionId },
      select: {
        id: true,
        province: true,
        city: true,
        region: true,
        area: true,
        locationSource: true,
      },
    });
    return {
      id: m.id,
      province: provinceName(m.province),
      city: m.city,
      region: m.region,
      area: m.area,
      source: m.locationSource,
    };
  }

  /**
   * Find places in the text of existing mentions (uploaded before detection existed, or after the
   * place list changed). Works in id order within a time budget; call again with `afterId` until
   * `done`. Manual locations are kept.
   */
  async detect(projectId: number, afterId = 0) {
    const started = Date.now();
    let processed = 0;
    let found = 0;
    let lastId = afterId;
    for (;;) {
      const rows = await this.prisma.mention.findMany({
        where: { projectId, id: { gt: lastId } },
        orderBy: { id: 'asc' },
        take: DETECT_BATCH,
        select: { id: true, title: true, content: true },
      });
      if (!rows.length) {
        return {
          processed,
          found,
          done: true,
          nextId: null,
          ...(await this.coverage(projectId)),
        };
      }
      const withLoc = rows.map((r) => ({ id: r.id, loc: locOf(r) }));
      found += withLoc.filter((r) => r.loc).length;
      const ids = rows.map((r) => r.id);
      const patch = withLoc.filter((r) => r.loc);
      // Write extra.loc (set or remove), then recompute the location columns from it.
      await this.prisma.$executeRaw`
        UPDATE mentions SET extra = JSON_REMOVE(COALESCE(extra, JSON_OBJECT()), '$.loc')
        WHERE id IN (${Prisma.join(ids)}) AND JSON_EXTRACT(extra, '$.loc') IS NOT NULL`;
      if (patch.length) {
        const cases = Prisma.join(
          patch.map(
            (p) =>
              Prisma.sql`WHEN ${p.id} THEN ${JSON.stringify({ loc: p.loc })}`,
          ),
          ' ',
        );
        await this.prisma.$executeRaw`
          UPDATE mentions
          SET extra = JSON_MERGE_PATCH(COALESCE(extra, JSON_OBJECT()), CASE id ${cases} END)
          WHERE id IN (${Prisma.join(patch.map((p) => p.id))})`;
      }
      await this.prisma.$executeRaw`
        UPDATE mentions m SET ${locationSet()} WHERE m.id IN (${Prisma.join(ids)})`;
      processed += rows.length;
      lastId = rows[rows.length - 1].id;
      if (Date.now() - started > DETECT_BUDGET_MS)
        return { processed, found, done: false, nextId: lastId };
    }
  }

  private async coverage(projectId: number) {
    const [r] = await this.prisma.$queryRaw<
      { total: unknown; located: unknown }[]
    >`
      SELECT COUNT(*) AS total, CAST(SUM(province IS NOT NULL OR region IS NOT NULL) AS SIGNED) AS located
      FROM mentions WHERE projectId = ${projectId}`;
    return { total: num(r?.total), located: num(r?.located) };
  }
}
