/**
 * Package prices named in posts ("IM3 7GB 28 hari Rp25.000", "vocer xl 15gb 30hr 50rb"), for
 * "Prices side by side". Pure functions; the service decides which posts to read.
 */

export interface Offer {
  quotaGb: number;
  price: number; // rupiah
  days: number | null;
}

const RP =
  /(?:rp\.?\s*)(\d{1,3}(?:[.,]\d{3})+|\d{1,7})(?:\s*(rb|ribu|k)\b)?|(\d{1,4}(?:[.,]\d{1,3})?)\s*(rb|ribu|k)\b/giu;
const GB = /(\d{1,4}(?:[.,]\d{1,2})?)\s*(gb|giga)\b/giu;
const DAYS = /(\d{1,3})\s*(hari|hr|days?)\b/giu;

const toNumber = (s: string) =>
  Number(s.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));

function prices(text: string) {
  const out: { at: number; value: number }[] = [];
  for (const m of text.matchAll(RP)) {
    let v: number;
    if (m[1]) {
      v = toNumber(m[1]);
      if (m[2]) v *= 1000; // "Rp 25rb"
    } else {
      v = toNumber(m[3]) * 1000; // "25rb", "25k"
    }
    // Package prices: Rp5.000 .. Rp2.000.000 (smaller amounts are fees and deductions)
    if (v >= 5000 && v <= 2_000_000)
      out.push({ at: m.index, value: Math.round(v) });
  }
  return out;
}

/**
 * Quota + price pairs in a post: each quota takes the nearest price (within 80 characters) and the
 * nearest validity. Unlimited plans and posts with many prices but no quota are skipped.
 */
export function extractOffers(text: string | null | undefined): Offer[] {
  if (!text) return [];
  const t = text.slice(0, 3000);
  const ps = prices(t);
  if (!ps.length) return [];
  const days = [...t.matchAll(DAYS)].map((m) => ({
    at: m.index,
    value: Number(m[1]),
  }));
  const out: Offer[] = [];
  const used = new Set<number>();
  for (const q of t.matchAll(GB)) {
    const gb = toNumber(q[1]);
    if (!(gb > 0 && gb <= 2000)) continue;
    const near = ps
      .filter((p) => !used.has(p.at) && Math.abs(p.at - q.index) <= 80)
      .sort((a, b) => Math.abs(a.at - q.index) - Math.abs(b.at - q.index))[0];
    if (!near) continue;
    used.add(near.at);
    const d = days
      .filter(
        (x) => Math.abs(x.at - q.index) <= 60 && x.value > 0 && x.value <= 365,
      )
      .sort((a, b) => Math.abs(a.at - q.index) - Math.abs(b.at - q.index))[0];
    out.push({ quotaGb: gb, price: near.value, days: d?.value ?? null });
  }
  return out;
}

/** Brand named closest before a position in the text (aliases lowercased, whole words). */
export function brandNear(
  text: string,
  brands: { brandId: number; names: string[] }[],
): number | null {
  const lower = text.toLowerCase();
  let best: { id: number; at: number } | null = null;
  for (const b of brands)
    for (const n of b.names) {
      const re = new RegExp(
        `(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
        'iu',
      );
      const m = re.exec(lower);
      if (m && (!best || m.index < best.at))
        best = { id: b.brandId, at: m.index };
    }
  return best?.id ?? null;
}
