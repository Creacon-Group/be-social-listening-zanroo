import { Injectable } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PrismaService } from '../../database/prisma.service.js';
import { Channel, SentimentLabel } from '../../generated/prisma/enums.js';
import { CIRCLE_OF_REGION, codesOf } from '../locations/areas.js';

export type DateRangePreset =
  'today' | '7d' | '30d' | '90d' | '365d' | 'custom';
export type Voice = 'owned' | 'earned';
export type PaidFilter = 'paid' | 'organic';
/** regular = public sources; group = posts in (private) Facebook groups Zanroo monitors. */
export type SourceFilter = 'regular' | 'group';
export type LocationFilter = 'known' | 'unknown';

const csv = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : value;

/** Shared by the dashboard, the mentions feed and the AI tools: one filter, one set of numbers. */
export class MentionFilterDto {
  @IsOptional()
  @IsIn(['today', '7d', '30d', '90d', '365d', 'custom'])
  range?: DateRangePreset = '7d';

  @ValidateIf((o: MentionFilterDto) => o.range === 'custom')
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string; // YYYY-MM-DD (WIB)

  @ValidateIf((o: MentionFilterDto) => o.range === 'custom')
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string; // YYYY-MM-DD (WIB), inclusive

  @IsOptional()
  @Transform(csv)
  @IsEnum(Channel, { each: true })
  channels?: Channel[]; // ?channels=X,TIKTOK

  @IsOptional()
  @Transform(csv)
  @IsEnum(SentimentLabel, { each: true })
  sentiments?: SentimentLabel[];

  @IsOptional()
  @Transform((p) => (csv(p) as string[] | undefined)?.map(Number))
  @IsInt({ each: true })
  brandIds?: number[];

  /** Topic categories; 0 means "no category". */
  @IsOptional()
  @Transform((p) => (csv(p) as string[] | undefined)?.map(Number))
  @IsInt({ each: true })
  categoryIds?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string; // keyword search (LIKE) on content

  /** owned = brand's own accounts (Zanroo "Brand Voice" tag or an account marked Official); earned = everyone else. */
  @IsOptional()
  @IsIn(['owned', 'earned'])
  voice?: Voice;

  /** Zanroo keywords (exact), e.g. a campaign keyword such as "Activation Tri". Any of them matches. */
  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  keywords?: string[];

  /** paid = authors an analyst marked as paid; organic = everyone else. */
  @IsOptional()
  @IsIn(['paid', 'organic'])
  paid?: PaidFilter;

  /** regular = public posts; group = posts in (private) Facebook groups. */
  @IsOptional()
  @IsIn(['regular', 'group'])
  source?: SourceFilter;

  /** Province names, e.g. "Jawa Barat". Any of them matches. */
  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  provinces?: string[];

  /** Client area master: circles, regions and areas (names). Any of them matches. */
  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  circles?: string[];

  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  regions?: string[];

  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  areas?: string[];

  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  cities?: string[];

  /** Private groups (the "Where" of posts in Facebook groups). Any of them matches. */
  @IsOptional()
  @Transform(csv)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  groups?: string[];

  /** known = mentions with a province; unknown = without. */
  @IsOptional()
  @IsIn(['known', 'unknown'])
  location?: LocationFilter;
}

export interface ResolvedFilter {
  projectId: number;
  from: Date; // UTC, inclusive
  to: Date; // UTC, exclusive
  channels?: Channel[];
  sentiments?: SentimentLabel[];
  brandIds?: number[];
  categoryIds?: number[];
  q?: string;
  voice?: Voice;
  keywords?: string[];
  paid?: PaidFilter;
  source?: SourceFilter;
  /** Province codes from the provinces filter. */
  provinceCodes?: string[];
  /** Regions from the circles and regions filters; an empty list matches nothing. */
  regions?: string[];
  areas?: string[];
  cities?: string[];
  groups?: string[];
  location?: LocationFilter;
  /** Project setting: whether neutral mentions are in the Net Sentiment base. */
  nssIncludeNeutral: boolean;
}

export const WIB_OFFSET_H = 7; // Indonesia has no DST; a "day" is a WIB calendar day
const DAY_MS = 86_400_000;
const wibDayStart = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);
export const toWibYmd = (d: Date) =>
  new Date(d.getTime() + WIB_OFFSET_H * 3_600_000).toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** How long the latest data day and project settings are reused per server instance. */
const CACHE_MS = 30_000;

@Injectable()
export class FilterResolver {
  constructor(private readonly prisma: PrismaService) {}

  // Every dashboard call resolves the filter first; these two lookups used to run one after the
  // other before the real query. Short-lived per-instance cache, so an upload shows within 30 s.
  private readonly asOfCache = new Map<
    number,
    { at: number; value: Promise<Date | null> }
  >();
  private readonly settingsCache = new Map<
    number,
    { at: number; value: Promise<ProjectFilterSettings> }
  >();

  private cached<T>(
    cache: Map<number, { at: number; value: Promise<T> }>,
    projectId: number,
    load: () => Promise<T>,
  ): Promise<T> {
    const hit = cache.get(projectId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = load();
    cache.set(projectId, { at: Date.now(), value });
    value.catch(() => cache.delete(projectId)); // never keep a failed lookup
    return value;
  }

  /** Drop cached lookups for a project, e.g. after its settings change. */
  invalidate(projectId: number) {
    this.asOfCache.delete(projectId);
    this.settingsCache.delete(projectId);
  }

  /** Latest mention date in the project: the anchor for Today / 7 / 30 day presets (data arrives in monthly batches). */
  dataAsOf(projectId: number): Promise<Date | null> {
    return this.cached(this.asOfCache, projectId, async () => {
      const r = await this.prisma.mention.aggregate({
        where: { projectId },
        _max: { publishedAt: true },
      });
      return r._max.publishedAt;
    });
  }

  /** Project settings the filter needs: Net Sentiment base and area groups. */
  settings(projectId: number): Promise<ProjectFilterSettings> {
    return this.cached(this.settingsCache, projectId, async () => {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { nssIncludeNeutral: true },
      });
      return { nssIncludeNeutral: project?.nssIncludeNeutral ?? true };
    });
  }

  async resolve(
    projectId: number,
    dto: MentionFilterDto,
  ): Promise<ResolvedFilter> {
    const settings = this.settings(projectId); // in parallel with the date lookup
    let from: Date;
    let to: Date;
    if (dto.range === 'custom' && dto.from && dto.to) {
      from = wibDayStart(dto.from);
      to = addDays(wibDayStart(dto.to), 1);
      if (to <= from) [from, to] = [addDays(to, -1), addDays(from, 1)];
    } else {
      const asOf = (await this.dataAsOf(projectId)) ?? new Date();
      const days =
        dto.range === 'today'
          ? 1
          : dto.range === '30d'
            ? 30
            : dto.range === '90d'
              ? 90
              : dto.range === '365d'
                ? 365
                : 7;
      to = addDays(wibDayStart(toWibYmd(asOf)), 1);
      from = addDays(to, -days);
    }
    const nonEmpty = <T>(a?: T[]) => (a?.length ? a : undefined);
    const { nssIncludeNeutral } = await settings;
    return {
      projectId,
      from,
      to,
      channels: nonEmpty(dto.channels),
      sentiments: nonEmpty(dto.sentiments),
      brandIds: nonEmpty(dto.brandIds),
      categoryIds: nonEmpty(dto.categoryIds),
      q: dto.q?.trim() || undefined,
      voice: dto.voice,
      keywords: nonEmpty(dto.keywords),
      paid: dto.paid,
      source: dto.source,
      provinceCodes: dto.provinces?.length
        ? [...new Set(dto.provinces.flatMap(codesOf))]
        : undefined,
      regions: regionsOf(dto),
      areas: nonEmpty(dto.areas),
      cities: nonEmpty(dto.cities),
      groups: nonEmpty(dto.groups),
      location: dto.location,
      nssIncludeNeutral,
    };
  }
}

export interface ProjectFilterSettings {
  nssIncludeNeutral: boolean;
}

/** Regions for the circles + regions filters (union), or undefined when neither is set. */
function regionsOf(dto: MentionFilterDto) {
  if (!dto.circles?.length && !dto.regions?.length) return undefined;
  const out = new Set(dto.regions ?? []);
  for (const [region, circle] of CIRCLE_OF_REGION)
    if (dto.circles?.includes(circle)) out.add(region);
  return [...out];
}

/** Period as shown to users: WIB dates, `to` inclusive. */
export const periodOf = (f: ResolvedFilter) => ({
  from: toWibYmd(f.from),
  to: toWibYmd(addDays(f.to, -1)),
});
