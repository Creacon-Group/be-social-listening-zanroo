import { describe, expect, it } from 'vitest';
import { codesOf, PROVINCE_REGION, REGIONS } from './areas.js';
import { TRI_AREAS } from './tri-areas.js';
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

  it('places every province in a region of the area master, except Jawa Barat', () => {
    for (const [p, r] of Object.entries(PROVINCE_REGION))
      if (p !== 'Jawa Barat') expect(REGIONS).toContain(r);
  });

  it('loads the 734 MCs of the area master', () => {
    expect(TRI_AREAS.flatMap((a) => a.mcs)).toHaveLength(734);
  });
});

describe('detectPlace with the area master', () => {
  const tri = (t: string) => {
    const p = detectPlace(t);
    return p && `${p.region ?? '-'}/${p.area ?? '-'}`;
  };
  it('finds the area from a district name', () => {
    expect(tri('sinyal di cibitung parah')).toBe('INNER JAKARTA/KAB BEKASI');
    expect(tri('aku di serpong kenceng')).toBe(
      'OUTER JAKARTA/KOTA TANGERANG SELATAN',
    );
    expect(tri('area tasikmalaya gangguan')).toBe('WEST JAVA/TASIKMALAYA');
  });
  it('keeps the region when the city spans areas', () => {
    expect(tri('bekasi lemot')).toBe('INNER JAKARTA/-');
    expect(tri('bandung hujan sinyal ilang')).toBe('WEST JAVA/-');
  });
  it('falls back to the region of the province', () => {
    expect(tri('di jatim dapet banyak')).toBe('EAST JAVA/-');
    expect(tri('wilayah jabar aja')).toBe('-/-');
  });
});
