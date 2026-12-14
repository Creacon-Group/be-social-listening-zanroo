import { PROVINCES } from '../analytics/regions.js';
import { PROVINCE_CODE } from './places.js';
import { PROVINCE_REGION } from './province-region.js';
import { TRI_AREAS } from './tri-areas.js';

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

export const AREA_BY_NAME = new Map(TRI_AREAS.map((a) => [a.area, a]));

/** Region -> circle, and the circles and regions of the client's area master, in its order. */
export const CIRCLE_OF_REGION = new Map(
  TRI_AREAS.map((a) => [a.region, a.circle]),
);
export const CIRCLES = [...new Set(TRI_AREAS.map((a) => a.circle))];
export const REGIONS = [...new Set(TRI_AREAS.map((a) => a.region))];

export { PROVINCE_REGION };

/** Province code -> region pairs, for SQL (Zanroo HASC locations have no city). */
export function regionOfProvinceCode(): [string, string][] {
  const out: [string, string][] = [];
  for (const [code, name] of Object.entries(PROVINCES)) {
    const r = PROVINCE_REGION[name];
    if (r) out.push([code, r]);
  }
  return out;
}

/** Label for mentions whose province is known but whose region is not (Jawa Barat without a city). */
export const UNPLACED = 'Region not known';
