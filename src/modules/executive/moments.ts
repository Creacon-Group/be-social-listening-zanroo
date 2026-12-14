/**
 * Calendar moments brands post around in Indonesia, for "Big moments". Dates of religious holidays
 * follow the government calendar (SKB) and may shift a day; windows cover the days brands post
 * for each moment. Placeholder list until the client confirms its own moment calendar.
 */
export interface Moment {
  key: string;
  name: string;
  from: string; // YYYY-MM-DD, WIB, inclusive
  to: string; // inclusive
}

type Def = {
  key: string;
  name: string;
  dates: Record<number, [string, string]>;
};

const fixed = (
  key: string,
  name: string,
  mmdd: string,
  before = 1,
  after = 1,
): Def => ({
  key,
  name,
  dates: Object.fromEntries(
    [2025, 2026, 2027].map((y) => {
      const d = new Date(`${y}-${mmdd}T00:00:00Z`);
      const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
      return [
        y,
        [
          ymd(d.getTime() - before * 86_400_000),
          ymd(d.getTime() + after * 86_400_000),
        ],
      ];
    }),
  ),
});

const DEFS: Def[] = [
  fixed('new-year', 'New Year', '01-01', 1, 1),
  {
    key: 'imlek',
    name: 'Chinese New Year',
    dates: {
      2025: ['2025-01-28', '2025-01-30'],
      2026: ['2026-02-16', '2026-02-18'],
      2027: ['2027-02-05', '2027-02-07'],
    },
  },
  fixed('valentine', "Valentine's Day", '02-14', 1, 0),
  {
    key: 'ramadan',
    name: 'Ramadan',
    dates: {
      2025: ['2025-03-01', '2025-03-29'],
      2026: ['2026-02-18', '2026-03-19'],
      2027: ['2027-02-08', '2027-03-09'],
    },
  },
  {
    key: 'idul-fitri',
    name: 'Idul Fitri (Lebaran)',
    dates: {
      2025: ['2025-03-30', '2025-04-07'],
      2026: ['2026-03-20', '2026-03-28'],
      2027: ['2027-03-10', '2027-03-18'],
    },
  },
  {
    key: 'idul-adha',
    name: 'Idul Adha',
    dates: {
      2025: ['2025-06-05', '2025-06-07'],
      2026: ['2026-05-26', '2026-05-28'],
      2027: ['2027-05-16', '2027-05-18'],
    },
  },
  {
    key: 'islamic-new-year',
    name: 'Islamic New Year',
    dates: {
      2025: ['2025-06-26', '2025-06-27'],
      2026: ['2026-06-16', '2026-06-17'],
      2027: ['2027-06-05', '2027-06-06'],
    },
  },
  {
    key: 'back-to-school',
    name: 'Back to school',
    dates: {
      2025: ['2025-07-07', '2025-07-20'],
      2026: ['2026-07-06', '2026-07-19'],
      2027: ['2027-07-05', '2027-07-18'],
    },
  },
  fixed('independence', 'Independence Day (17 Agustus)', '08-17', 3, 1),
  {
    key: 'maulid',
    name: "Prophet's Birthday (Maulid)",
    dates: {
      2025: ['2025-09-04', '2025-09-05'],
      2026: ['2026-08-25', '2026-08-26'],
      2027: ['2027-08-14', '2027-08-15'],
    },
  },
  fixed('hari-pelanggan', 'Hari Pelanggan Nasional', '09-04', 0, 0),
  fixed('hari-batik', 'Hari Batik', '10-02', 0, 0),
  fixed('sumpah-pemuda', 'Sumpah Pemuda', '10-28', 1, 0),
  fixed('11-11', '11.11 shopping day', '11-11', 1, 1),
  fixed('12-12', '12.12 Harbolnas', '12-12', 1, 1),
  fixed('christmas', 'Christmas', '12-25', 2, 1),
];

/** Moments of one calendar year, in date order. */
export function momentsOf(year: number): Moment[] {
  return DEFS.filter((d) => d.dates[year])
    .map((d) => ({
      key: d.key,
      name: d.name,
      from: d.dates[year][0],
      to: d.dates[year][1],
    }))
    .sort((a, b) => a.from.localeCompare(b.from));
}
