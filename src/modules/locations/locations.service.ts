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
  type AreaGroups,
  areaGroupsOf,
  areaOfProvince,
  DEFAULT_AREA_GROUPS,
  OTHER_AREA,
  provinceName,
} from './areas.js';
import { citiesByProvince, PROVINCE_CODE, PROVINCE_NAMES } from './places.js';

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

  /** Provinces, cities and area groups for pickers and the area settings. */
  async options(projectId: number) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { areaGroups: true },
    });
    if (!project) throw new NotFoundException('Project not found');
    return {
      provinces: PROVINCE_NAMES,
      cities: citiesByProvince(),
      areaGroups: areaGroupsOf(project.areaGroups),
      isDefault: !project.areaGroups,
      defaultAreaGroups: DEFAULT_AREA_GROUPS,
    };
  }

  /** Replace the area groups (null = back to the default grouping). */
  async setAreaGroups(projectId: number, groups: AreaGroups | null) {
    const clean = groups ? areaGroupsOf(groups) : null;
    await this.prisma.project.update({
      where: { id: projectId },
      data: { areaGroups: clean ?? Prisma.DbNull },
    });
    this.filters.invalidate(projectId);
    return this.options(projectId);
  }

  /** Area / province / city breakdown for the filter, with change against the previous period. */
  async areas(projectId: number, dto: MentionFilterDto) {
    const f = await this.filters.resolve(projectId, dto);
    const { areaGroups } = await this.filters.settings(projectId);
    const span = f.to.getTime() - f.from.getTime();
    const prev: ResolvedFilter = {
      ...f,
      from: new Date(f.from.getTime() - span),
      to: f.from,
    };
    const where = (x: ResolvedFilter) =>
      Prisma.sql`${mentionSqlWhere(x)} ${brandExistsSql(x)}`;

    const [byProvince, prevByProvince, sources, cities, topics, brands] =
      await Promise.all([
        this.prisma.$queryRaw<Row[]>`
          SELECT m.province AS code, ${COUNTS},
                 CAST(SUM(m.engagements) AS SIGNED) AS engagements
          FROM mentions m WHERE ${where(f)}
          GROUP BY m.province`,
        this.prisma.$queryRaw<{ code: string | null; total: unknown }[]>`
          SELECT m.province AS code, COUNT(*) AS total
          FROM mentions m WHERE ${where(prev)}
          GROUP BY m.province`,
        this.prisma.$queryRaw<{ source: string | null; total: unknown }[]>`
          SELECT m.locationSource AS source, COUNT(*) AS total
          FROM mentions m WHERE ${where(f)}
          GROUP BY m.locationSource`,
        this.prisma.$queryRaw<{ code: string; city: string; total: unknown }[]>`
          SELECT m.province AS code, m.city AS city, COUNT(*) AS total
          FROM mentions m WHERE ${where(f)} AND m.city IS NOT NULL
          GROUP BY m.province, m.city`,
        this.prisma.$queryRaw<{ code: string; name: string; total: unknown }[]>`
          SELECT m.province AS code, c.name AS name, COUNT(*) AS total
          FROM mention_categories mc
          JOIN mentions m ON m.id = mc.mentionId
          JOIN categories c ON c.id = mc.categoryId
          WHERE ${where(f)} AND m.province IS NOT NULL
          GROUP BY m.province, c.name`,
        this.prisma.$queryRaw<
          (Row & {
            code: string;
            brandId: number;
            name: string;
            isOwn: unknown;
          })[]
        >`
          SELECT m.province AS code, b.id AS brandId, b.name AS name, b.isOwn AS isOwn, ${COUNTS}
          FROM mention_brands mb
          JOIN mentions m ON m.id = mb.mentionId
          JOIN brands b ON b.id = mb.brandId
          WHERE ${mentionSqlWhere(f)} AND m.province IS NOT NULL
            ${f.brandIds ? Prisma.sql`AND mb.brandId IN (${Prisma.join(f.brandIds)})` : Prisma.empty}
          GROUP BY m.province, b.id, b.name, b.isOwn`,
      ]);

    const mx = (r: CountsRow) => metrics(r, f.nssIncludeNeutral);
    const total = byProvince.reduce((a, r) => a + num(r.total), 0);
    const located = byProvince
      .filter((r) => r.code)
      .reduce((a, r) => a + num(r.total), 0);
    const prevTotal = prevByProvince.reduce((a, r) => a + num(r.total), 0);

    // Codes -> province names (Zanroo sends a few older codes for the same province).
    const nameOf = (code: unknown) =>
      provinceName(code as string) ?? String(code);
    type Acc = {
      total: number;
      positive: number;
      neutral: number;
      negative: number;
      engagements: number;
    };
    const empty = (): Acc => ({
      total: 0,
      positive: 0,
      neutral: 0,
      negative: 0,
      engagements: 0,
    });
    const prov = new Map<string, Acc>();
    for (const r of byProvince) {
      if (!r.code) continue;
      const a = prov.get(nameOf(r.code)) ?? empty();
      a.total += num(r.total);
      a.positive += num(r.positive);
      a.neutral += num(r.neutral);
      a.negative += num(r.negative);
      a.engagements += num(r.engagements);
      prov.set(nameOf(r.code), a);
    }
    const prevProv = new Map<string, number>();
    for (const r of prevByProvince)
      if (r.code)
        prevProv.set(
          nameOf(r.code),
          (prevProv.get(nameOf(r.code)) ?? 0) + num(r.total),
        );

    const top = <T extends { total: number }>(list: T[], n: number) =>
      list.sort((a, b) => b.total - a.total).slice(0, n);
    const citiesOf = (name: string) =>
      top(
        [
          ...cities
            .filter((c) => nameOf(c.code) === name)
            .reduce(
              (m, c) => m.set(c.city, (m.get(c.city) ?? 0) + num(c.total)),
              new Map<string, number>(),
            ),
        ].map(([city, t]) => ({ city, total: t })),
        5,
      );
    const topicsOf = (name: string) =>
      top(
        [
          ...topics
            .filter((c) => nameOf(c.code) === name)
            .reduce(
              (m, c) => m.set(c.name, (m.get(c.name) ?? 0) + num(c.total)),
              new Map<string, number>(),
            ),
        ].map(([topic, t]) => ({ name: topic, total: t })),
        3,
      );
    const brandsOf = (name: string) => {
      const acc = new Map<
        number,
        { brandId: number; name: string; isOwn: boolean } & Acc
      >();
      for (const b of brands.filter((x) => nameOf(x.code) === name)) {
        const a = acc.get(b.brandId) ?? {
          brandId: b.brandId,
          name: b.name,
          isOwn: !!Number(b.isOwn),
          ...empty(),
        };
        a.total += num(b.total);
        a.positive += num(b.positive);
        a.neutral += num(b.neutral);
        a.negative += num(b.negative);
        acc.set(b.brandId, a);
      }
      const list = [...acc.values()];
      const sum = list.reduce((s, b) => s + b.total, 0);
      return top(list, 6).map((b) => ({
        brandId: b.brandId,
        name: b.name,
        isOwn: b.isOwn,
        ...mx(b),
        sov: pct(b.total, sum),
      }));
    };

    const areaOf = areaOfProvince(areaGroups);
    const provinces = [...prov.entries()].map(([name, a]) => {
      const before = prevProv.get(name) ?? 0;
      return {
        name,
        code: PROVINCE_CODE[name] ?? null,
        area: areaOf.get(name) ?? OTHER_AREA,
        ...mx(a),
        engagements: a.engagements,
        share: pct(a.total, located),
        previousTotal: before,
        change: growth(a.total, before),
        cities: citiesOf(name),
        topics: topicsOf(name),
        brands: brandsOf(name),
      };
    });
    provinces.sort((a, b) => b.total - a.total);

    const areaNames = [...Object.keys(areaGroups), OTHER_AREA];
    const areas = areaNames
      .map((area) => {
        const list = provinces.filter((p) => p.area === area);
        const a = list.reduce(
          (s, p) => ({
            total: s.total + p.total,
            positive: s.positive + p.positive,
            neutral: s.neutral + p.neutral,
            negative: s.negative + p.negative,
            engagements: s.engagements + p.engagements,
          }),
          empty(),
        );
        const before = list.reduce((s, p) => s + p.previousTotal, 0);
        return {
          name: area,
          provinces: (areaGroups[area] ?? list.map((p) => p.name)).length,
          ...mx(a),
          engagements: a.engagements,
          share: pct(a.total, located),
          previousTotal: before,
          change: growth(a.total, before),
          topProvinces: list
            .slice(0, 3)
            .map((p) => ({ name: p.name, total: p.total })),
        };
      })
      .filter((a) => a.name !== OTHER_AREA || a.total > 0)
      .sort((a, b) => b.total - a.total);

    const bySource = Object.fromEntries(
      sources.map((s) => [s.source ?? 'unknown', num(s.total)]),
    );
    return {
      period: periodOf(f),
      total,
      located,
      unlocated: total - located,
      locatedShare: pct(located, total),
      previousTotal: prevTotal,
      sources: {
        hasc: bySource.hasc ?? 0,
        text: bySource.text ?? 0,
        manual: bySource.manual ?? 0,
        unknown: bySource.unknown ?? 0,
      },
      areas,
      provinces,
    };
  }

  /**
   * Set a mention's location by hand (province name + optional city), or clear the manual
   * location so the automatic one (Zanroo / text) applies again.
   */
  async setMentionLocation(
    projectId: number,
    mentionId: number,
    input: { province: string | null; city?: string | null },
  ) {
    const row = await this.prisma.mention.findFirst({
      where: { id: mentionId, projectId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Mention not found');
    if (input.province === null) {
      // Back to automatic: clear the manual flag and recompute from HASC / text.
      await this.prisma.$executeRaw`
        UPDATE mentions m SET m.locationSource = NULL WHERE m.id = ${mentionId}`;
      await this.prisma.$executeRaw`
        UPDATE mentions m SET ${locationSet()} WHERE m.id = ${mentionId}`;
    } else {
      const code = PROVINCE_CODE[input.province];
      if (!code)
        throw new BadRequestException(`Unknown province: ${input.province}`);
      const city = input.city?.trim().slice(0, 80) || null;
      await this.prisma.mention.update({
        where: { id: mentionId },
        data: { province: code, city, locationSource: 'manual' },
      });
    }
    return this.mentionLocation(mentionId);
  }

  async mentionLocation(mentionId: number) {
    const m = await this.prisma.mention.findUniqueOrThrow({
      where: { id: mentionId },
      select: { id: true, province: true, city: true, locationSource: true },
    });
    return {
      id: m.id,
      province: provinceName(m.province),
      city: m.city,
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
      SELECT COUNT(*) AS total, CAST(SUM(province IS NOT NULL) AS SIGNED) AS located
      FROM mentions WHERE projectId = ${projectId}`;
    return { total: num(r?.total), located: num(r?.located) };
  }
}
