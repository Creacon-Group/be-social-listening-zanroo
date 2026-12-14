import { describe, expect, it } from 'vitest';
import { brandNear, extractOffers } from './prices.js';

describe('extractOffers', () => {
  it('reads quota, price and validity', () => {
    expect(
      extractOffers(
        'Bila ada yg minat vocer ime3 7Gb 28 hari. Saya jual 25K saja',
      ),
    ).toEqual([{ quotaGb: 7, price: 25_000, days: 28 }]);
    expect(extractOffers('Paket 150 GB Rp150.000 untuk 28 hari')).toEqual([
      { quotaGb: 150, price: 150_000, days: 28 },
    ]);
    expect(
      extractOffers('ngetest di cikarang beli yang 40rb/7hari unlimited 5G'),
    ).toEqual([]);
  });

  it('pairs each quota with its nearest price', () => {
    expect(extractOffers('10GB 30rb, 25GB 55rb')).toEqual([
      { quotaGb: 10, price: 30_000, days: null },
      { quotaGb: 25, price: 55_000, days: null },
    ]);
  });

  it('ignores numbers that are not prices', () => {
    expect(extractOffers('sehari kisaran 5-10gb')).toEqual([]);
    expect(extractOffers('Rp 5 juta 10gb')).toEqual([]);
  });
});

describe('brandNear', () => {
  it('finds the first brand named', () => {
    const brands = [
      { brandId: 1, names: ['im3', 'indosat'] },
      { brandId: 2, names: ['xl'] },
    ];
    expect(brandNear('vocer IM3 7gb vs xl', brands)).toBe(1);
    expect(brandNear('excel', brands)).toBeNull();
  });
});
