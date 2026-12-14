import { describe, expect, it } from 'vitest';
import { toWibYmd } from '../mentions/mention-filter.js';
import { compareWindows, rankOf } from './ranking.service.js';

const end = (ymd: string) =>
  new Date(new Date(`${ymd}T00:00:00+07:00`).getTime() + 86_400_000);
const days = (w: { from: Date; to: Date }) =>
  `${toWibYmd(w.from)}..${toWibYmd(new Date(w.to.getTime() - 1))}`;

describe('compareWindows', () => {
  it('week on week: last 7 days vs the 7 before', () => {
    const w = compareWindows(end('2026-10-28'), 'wow');
    expect(days(w.current)).toBe('2026-10-22..2026-10-28');
    expect(days(w.previous)).toBe('2026-10-15..2026-10-21');
  });

  it('month on month: month so far vs the same days a month earlier', () => {
    const w = compareWindows(end('2026-10-28'), 'mom');
    expect(days(w.current)).toBe('2026-10-01..2026-10-28');
    expect(days(w.previous)).toBe('2026-09-01..2026-09-28');
  });

  it('clamps to shorter months', () => {
    const w = compareWindows(end('2026-03-31'), 'mom');
    expect(days(w.previous)).toBe('2026-02-01..2026-02-28');
  });

  it('year on year: the same dates a year earlier', () => {
    const w = compareWindows(end('2026-10-28'), 'yoy');
    expect(days(w.previous)).toBe('2025-10-01..2025-10-28');
  });
});

describe('rankOf', () => {
  it('gives ties the same rank and skips the next (1, 1, 3)', () => {
    const a = { total: 65 };
    const b = { total: 65 };
    const c = { total: 59 };
    const r = rankOf([c, a, b]);
    expect([r.get(a), r.get(b), r.get(c)]).toEqual([1, 1, 3]);
  });
});
