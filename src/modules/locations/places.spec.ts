import { describe, expect, it } from 'vitest';
import { codesOf, areaGroupsOf, DEFAULT_AREA_GROUPS } from './areas.js';
import { detectPlace } from './places.js';

const at = (t: string | null) => {
  const p = detectPlace(t);
  return p && `${p.provinceName}/${p.city ?? '-'}`;
};

describe('detectPlace', () => {
  it('finds cities and their province', () => {
    expect(at('Ini xl area tasikmalaya gangguan ya?')).toBe(
      'Jawa Barat/Tasikmalaya',
    );
    expect(at('ngetest di cikarang beli yang 40rb')).toBe('Jawa Barat/Bekasi');
    expect(at('bandar lampung sinyal ilang')).toBe('Lampung/Bandar Lampung');
    expect(at('Jakarta Selatan error')).toBe('DKI Jakarta/Jakarta');
  });

  it('prefers a city over a province name', () => {
    expect(at('jaringan di jabar parah, aku di bekasi')).toBe(
      'Jawa Barat/Bekasi',
    );
    expect(at('papua barat daya, tepatnya sorong')).toBe(
      'Papua Barat Daya/Sorong',
    );
  });

  it('needs a place word before names that are also ordinary words', () => {
    expect(at('Kita Serang Rame Rame Group RT RW')).toBeNull();
    expect(at('nasib malang banget kuota abis')).toBeNull();
    expect(at('padang rumput hijau')).toBeNull();
    expect(at('sehari kisaran 5-10gb')).toBeNull();
    expect(at('lombok ijo pedes')).toBeNull();
    expect(at('sinyal tri di malang lemot')).toBe('Jawa Timur/Malang');
    expect(at('saya di serang banten')).toBe('Banten/Serang');
    expect(at('orang padang')).toBe('Sumatera Barat/Padang');
  });

  it('matches whole words only', () => {
    expect(at('acehnya')).toBeNull();
    expect(at('')).toBeNull();
    expect(at(null)).toBeNull();
  });
});

describe('area groups', () => {
  it('maps a province name to every code Zanroo uses for it', () => {
    expect(codesOf('Jawa Barat').sort()).toEqual(['ID.JB', 'ID.JR']);
  });

  it('cleans stored groups and falls back to the default', () => {
    expect(areaGroupsOf(null)).toBe(DEFAULT_AREA_GROUPS);
    expect(
      areaGroupsOf({ A: ['Bali', 'Nowhere'], B: ['Bali', 'Aceh'] }),
    ).toEqual({
      A: ['Bali'],
      B: ['Aceh'],
    });
  });

  it('puts every province in exactly one default area', () => {
    const all = Object.values(DEFAULT_AREA_GROUPS).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(38);
  });
});
