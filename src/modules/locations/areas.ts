import { PROVINCES } from '../analytics/regions.js';
import { PROVINCE_CODE, PROVINCE_NAMES } from './places.js';

/** { area name: province names }. */
export type AreaGroups = Record<string, string[]>;

/**
 * Placeholder grouping until the client sends its own area master: provinces grouped roughly the
 * way operators split Indonesia into sales areas. Projects can replace it (projects.areaGroups).
 */
export const DEFAULT_AREA_GROUPS: AreaGroups = {
  Sumatera: [
    'Aceh',
    'Sumatera Utara',
    'Sumatera Barat',
    'Riau',
    'Kepulauan Riau',
    'Jambi',
    'Sumatera Selatan',
    'Kepulauan Bangka Belitung',
    'Bengkulu',
    'Lampung',
  ],
  'Jakarta & Banten': ['DKI Jakarta', 'Banten'],
  'Jawa Barat': ['Jawa Barat'],
  'Jawa Tengah & DIY': ['Jawa Tengah', 'DI Yogyakarta'],
  'Jawa Timur & Bali Nusra': [
    'Jawa Timur',
    'Bali',
    'Nusa Tenggara Barat',
    'Nusa Tenggara Timur',
  ],
  Kalimantan: [
    'Kalimantan Barat',
    'Kalimantan Tengah',
    'Kalimantan Selatan',
    'Kalimantan Timur',
    'Kalimantan Utara',
  ],
  'Sulawesi & Maluku Papua': [
    'Sulawesi Utara',
    'Gorontalo',
    'Sulawesi Tengah',
    'Sulawesi Barat',
    'Sulawesi Selatan',
    'Sulawesi Tenggara',
    'Maluku',
    'Maluku Utara',
    'Papua',
    'Papua Barat',
    'Papua Selatan',
    'Papua Tengah',
    'Papua Pegunungan',
    'Papua Barat Daya',
  ],
};

/** Province name for any code Zanroo or the text detector uses. */
export const provinceName = (code: string | null | undefined) =>
  code ? (PROVINCES[code] ?? null) : null;

/** Every code that means this province (Zanroo still sends some older codes). */
export function codesOf(name: string): string[] {
  const codes = Object.entries(PROVINCES)
    .filter(([, n]) => n === name)
    .map(([c]) => c);
  const own = PROVINCE_CODE[name];
  return own && !codes.includes(own) ? [...codes, own] : codes;
}

/** Stored groups, cleaned: known province names only, each province in one area at most. */
export function areaGroupsOf(stored: unknown): AreaGroups {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored))
    return DEFAULT_AREA_GROUPS;
  const seen = new Set<string>();
  const out: AreaGroups = {};
  for (const [area, list] of Object.entries(
    stored as Record<string, unknown>,
  )) {
    // Commas separate values in query strings (?areas=A,B), so they can't be part of a name.
    const name = area.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name || !Array.isArray(list)) continue;
    const provinces = list.filter(
      (p): p is string =>
        typeof p === 'string' && PROVINCE_NAMES.includes(p) && !seen.has(p),
    );
    provinces.forEach((p) => seen.add(p));
    out[name] = provinces;
  }
  return Object.keys(out).length ? out : DEFAULT_AREA_GROUPS;
}

/** Province name -> area name. */
export function areaOfProvince(groups: AreaGroups): Map<string, string> {
  const map = new Map<string, string>();
  for (const [area, provinces] of Object.entries(groups))
    for (const p of provinces) map.set(p, area);
  return map;
}

export const OTHER_AREA = 'Unassigned';
