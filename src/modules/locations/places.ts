import { PROVINCE_REGION } from './province-region.js';
import { TRI_ALIASES, TRI_AREAS } from './tri-areas.js';

/**
 * Indonesian provinces and the cities / regencies people name in posts, for finding a post's area
 * in its text when Zanroo sends no location (HASC). Province codes follow the HASC codes in
 * analytics/regions.ts, so text and Zanroo locations land in the same province.
 */

/** Canonical code per province (38 provinces). */
export const PROVINCE_CODE: Record<string, string> = {
  Aceh: 'ID.AC',
  'Sumatera Utara': 'ID.SU',
  'Sumatera Barat': 'ID.SB',
  Riau: 'ID.RI',
  'Kepulauan Riau': 'ID.KR',
  Jambi: 'ID.JA',
  'Sumatera Selatan': 'ID.SS',
  'Kepulauan Bangka Belitung': 'ID.BB',
  Bengkulu: 'ID.BE',
  Lampung: 'ID.LA',
  'DKI Jakarta': 'ID.JK',
  Banten: 'ID.BT',
  'Jawa Barat': 'ID.JR',
  'Jawa Tengah': 'ID.JT',
  'DI Yogyakarta': 'ID.YO',
  'Jawa Timur': 'ID.JI',
  Bali: 'ID.BA',
  'Nusa Tenggara Barat': 'ID.NB',
  'Nusa Tenggara Timur': 'ID.NT',
  'Kalimantan Barat': 'ID.KB',
  'Kalimantan Tengah': 'ID.KT',
  'Kalimantan Selatan': 'ID.KS',
  'Kalimantan Timur': 'ID.KI',
  'Kalimantan Utara': 'ID.KU',
  'Sulawesi Utara': 'ID.SA',
  Gorontalo: 'ID.GO',
  'Sulawesi Tengah': 'ID.ST',
  'Sulawesi Barat': 'ID.SR',
  'Sulawesi Selatan': 'ID.SN',
  'Sulawesi Tenggara': 'ID.SG',
  Maluku: 'ID.MA',
  'Maluku Utara': 'ID.MU',
  Papua: 'ID.PA',
  'Papua Barat': 'ID.PB',
  'Papua Selatan': 'ID.PS',
  'Papua Tengah': 'ID.PT',
  'Papua Pegunungan': 'ID.PP',
  'Papua Barat Daya': 'ID.PD',
};

export const PROVINCE_NAMES = Object.keys(PROVINCE_CODE);

const AREA_OF = new Map(TRI_AREAS.map((a) => [a.area, a]));

/** Other ways people write a province (no city). */
const PROVINCE_ALIASES: Record<string, string[]> = {
  Aceh: ['aceh'],
  'Sumatera Utara': ['sumatera utara', 'sumatra utara', 'sumut'],
  'Sumatera Barat': ['sumatera barat', 'sumatra barat', 'sumbar'],
  Riau: ['riau'],
  'Kepulauan Riau': ['kepulauan riau', 'kepri'],
  Jambi: ['jambi'],
  'Sumatera Selatan': ['sumatera selatan', 'sumatra selatan', 'sumsel'],
  'Kepulauan Bangka Belitung': [
    'bangka belitung',
    'babel',
    'bangka',
    'belitung',
  ],
  Bengkulu: ['bengkulu'],
  Lampung: ['lampung'],
  'DKI Jakarta': ['dki jakarta', 'dki'],
  Banten: ['banten'],
  'Jawa Barat': ['jawa barat', 'jabar'],
  'Jawa Tengah': ['jawa tengah', 'jateng'],
  'DI Yogyakarta': ['di yogyakarta', 'diy'],
  'Jawa Timur': ['jawa timur', 'jatim'],
  Bali: ['bali'],
  'Nusa Tenggara Barat': ['nusa tenggara barat', 'ntb'],
  'Nusa Tenggara Timur': ['nusa tenggara timur', 'ntt'],
  'Kalimantan Barat': ['kalimantan barat', 'kalbar'],
  'Kalimantan Tengah': ['kalimantan tengah', 'kalteng'],
  'Kalimantan Selatan': ['kalimantan selatan', 'kalsel'],
  'Kalimantan Timur': ['kalimantan timur', 'kaltim'],
  'Kalimantan Utara': ['kalimantan utara', 'kaltara'],
  'Sulawesi Utara': ['sulawesi utara', 'sulut'],
  Gorontalo: ['gorontalo'],
  'Sulawesi Tengah': ['sulawesi tengah', 'sulteng'],
  'Sulawesi Barat': ['sulawesi barat', 'sulbar'],
  'Sulawesi Selatan': ['sulawesi selatan', 'sulsel'],
  'Sulawesi Tenggara': ['sulawesi tenggara', 'sultra'],
  Maluku: ['maluku'],
  'Maluku Utara': ['maluku utara', 'malut'],
  Papua: ['papua'],
  'Papua Barat': ['papua barat', 'pabar'],
  'Papua Selatan': ['papua selatan'],
  'Papua Tengah': ['papua tengah'],
  'Papua Pegunungan': ['papua pegunungan'],
  'Papua Barat Daya': ['papua barat daya'],
};

/**
 * City / regency -> [province, aliases]. The first alias is how the city is shown.
 * Aliases starting with "?" are also ordinary words (malang = unlucky, serang = attack, padang =
 * field, medan = terrain, lombok = chili): they only count after a place word such as "di",
 * "dari", "area" or "kota".
 */
const CITIES: [string, string[]][] = [
  // Jakarta & Banten
  [
    'DKI Jakarta',
    [
      'Jakarta',
      'jkt',
      'jaksel',
      'jakarta selatan',
      'jakut',
      'jakarta utara',
      'jakbar',
      'jakarta barat',
      'jaktim',
      'jakarta timur',
      'jakpus',
      'jakarta pusat',
      'kepulauan seribu',
    ],
  ],
  [
    'Banten',
    ['Tangerang', 'tangerang selatan', 'tangsel', 'tng', 'bsd', 'bintaro'],
  ],
  ['Banten', ['Serang', '?serang']],
  ['Banten', ['Cilegon']],
  ['Banten', ['Pandeglang']],
  ['Banten', ['Lebak', '?lebak', 'rangkasbitung']],
  // Jawa Barat
  ['Jawa Barat', ['Bandung', 'bdg', 'bandung barat']],
  ['Jawa Barat', ['Cimahi']],
  ['Jawa Barat', ['Bogor', 'cibinong']],
  ['Jawa Barat', ['Depok']],
  ['Jawa Barat', ['Bekasi', 'cikarang']],
  ['Jawa Barat', ['Karawang']],
  ['Jawa Barat', ['Purwakarta']],
  ['Jawa Barat', ['Subang']],
  ['Jawa Barat', ['Cirebon']],
  ['Jawa Barat', ['Indramayu']],
  ['Jawa Barat', ['Majalengka']],
  ['Jawa Barat', ['Kuningan', '?kuningan']],
  ['Jawa Barat', ['Sumedang']],
  ['Jawa Barat', ['Garut']],
  ['Jawa Barat', ['Tasikmalaya', 'tasik']],
  ['Jawa Barat', ['Ciamis']],
  ['Jawa Barat', ['Banjar', '?banjar']],
  ['Jawa Barat', ['Pangandaran']],
  ['Jawa Barat', ['Sukabumi', 'pelabuhan ratu']],
  ['Jawa Barat', ['Cianjur']],
  // Jawa Tengah
  ['Jawa Tengah', ['Semarang', 'smg']],
  ['Jawa Tengah', ['Surakarta', '?solo']],
  ['Jawa Tengah', ['Pekalongan']],
  ['Jawa Tengah', ['Tegal', '?tegal']],
  ['Jawa Tengah', ['Brebes']],
  ['Jawa Tengah', ['Cilacap']],
  ['Jawa Tengah', ['Banyumas', 'purwokerto']],
  ['Jawa Tengah', ['Purbalingga']],
  ['Jawa Tengah', ['Banjarnegara']],
  ['Jawa Tengah', ['Kebumen']],
  ['Jawa Tengah', ['Purworejo']],
  ['Jawa Tengah', ['Magelang']],
  ['Jawa Tengah', ['Temanggung']],
  ['Jawa Tengah', ['Wonosobo']],
  ['Jawa Tengah', ['Salatiga']],
  ['Jawa Tengah', ['Boyolali']],
  ['Jawa Tengah', ['Klaten']],
  ['Jawa Tengah', ['Sukoharjo']],
  ['Jawa Tengah', ['Wonogiri']],
  ['Jawa Tengah', ['Karanganyar']],
  ['Jawa Tengah', ['Sragen']],
  ['Jawa Tengah', ['Grobogan', 'purwodadi']],
  ['Jawa Tengah', ['Blora', 'cepu']],
  ['Jawa Tengah', ['Rembang']],
  ['Jawa Tengah', ['Pati', '?pati']],
  ['Jawa Tengah', ['Kudus', '?kudus']],
  ['Jawa Tengah', ['Jepara']],
  ['Jawa Tengah', ['Demak']],
  ['Jawa Tengah', ['Kendal']],
  ['Jawa Tengah', ['Batang', '?batang']],
  ['Jawa Tengah', ['Pemalang']],
  // DIY
  ['DI Yogyakarta', ['Yogyakarta', 'jogja', 'jogjakarta', 'yogya', 'jogjes']],
  ['DI Yogyakarta', ['Sleman']],
  ['DI Yogyakarta', ['Bantul']],
  ['DI Yogyakarta', ['Gunungkidul', 'gunung kidul', 'wonosari']],
  ['DI Yogyakarta', ['Kulon Progo', 'kulonprogo']],
  // Jawa Timur
  ['Jawa Timur', ['Surabaya', 'sby', 'suroboyo']],
  ['Jawa Timur', ['Malang', '?malang']],
  ['Jawa Timur', ['Batu', '?batu']],
  ['Jawa Timur', ['Sidoarjo']],
  ['Jawa Timur', ['Gresik']],
  ['Jawa Timur', ['Mojokerto']],
  ['Jawa Timur', ['Pasuruan']],
  ['Jawa Timur', ['Probolinggo']],
  ['Jawa Timur', ['Lumajang']],
  ['Jawa Timur', ['Jember']],
  ['Jawa Timur', ['Banyuwangi']],
  ['Jawa Timur', ['Bondowoso']],
  ['Jawa Timur', ['Situbondo']],
  ['Jawa Timur', ['Kediri', 'pare kediri']],
  ['Jawa Timur', ['Blitar']],
  ['Jawa Timur', ['Tulungagung']],
  ['Jawa Timur', ['Trenggalek']],
  ['Jawa Timur', ['Madiun']],
  ['Jawa Timur', ['Ngawi']],
  ['Jawa Timur', ['Ponorogo']],
  ['Jawa Timur', ['Pacitan']],
  ['Jawa Timur', ['Magetan']],
  ['Jawa Timur', ['Nganjuk']],
  ['Jawa Timur', ['Jombang']],
  ['Jawa Timur', ['Bojonegoro']],
  ['Jawa Timur', ['Tuban']],
  ['Jawa Timur', ['Lamongan']],
  ['Jawa Timur', ['Madura']],
  ['Jawa Timur', ['Bangkalan']],
  ['Jawa Timur', ['Sampang']],
  ['Jawa Timur', ['Pamekasan']],
  ['Jawa Timur', ['Sumenep']],
  // Bali & Nusa Tenggara
  ['Bali', ['Denpasar']],
  ['Bali', ['Badung', 'kuta', 'canggu', 'seminyak', 'jimbaran', 'nusa dua']],
  ['Bali', ['Gianyar', 'ubud']],
  ['Bali', ['Tabanan']],
  ['Bali', ['Buleleng', 'singaraja']],
  ['Bali', ['Karangasem']],
  ['Bali', ['Klungkung']],
  ['Bali', ['Jembrana', 'negara bali']],
  ['Nusa Tenggara Barat', ['Mataram']],
  [
    'Nusa Tenggara Barat',
    [
      'Lombok',
      '?lombok',
      'lombok tengah',
      'lombok timur',
      'lombok barat',
      'lombok utara',
    ],
  ],
  ['Nusa Tenggara Barat', ['Sumbawa']],
  ['Nusa Tenggara Barat', ['Bima', '?bima']],
  ['Nusa Tenggara Barat', ['Dompu']],
  ['Nusa Tenggara Timur', ['Kupang']],
  ['Nusa Tenggara Timur', ['Labuan Bajo', 'manggarai']],
  ['Nusa Tenggara Timur', ['Ende', '?ende']],
  ['Nusa Tenggara Timur', ['Maumere', 'sikka']],
  ['Nusa Tenggara Timur', ['Flores']],
  ['Nusa Tenggara Timur', ['Sumba', 'waingapu']],
  ['Nusa Tenggara Timur', ['Atambua', 'belu']],
  ['Nusa Tenggara Timur', ['Alor']],
  // Sumatera
  ['Aceh', ['Banda Aceh']],
  ['Aceh', ['Lhokseumawe']],
  ['Aceh', ['Langsa']],
  ['Aceh', ['Meulaboh']],
  ['Aceh', ['Sabang', '?sabang']],
  ['Aceh', ['Bireuen']],
  ['Aceh', ['Takengon']],
  ['Sumatera Utara', ['Medan', '?medan', 'mdn']],
  ['Sumatera Utara', ['Binjai']],
  ['Sumatera Utara', ['Deli Serdang', 'lubuk pakam']],
  ['Sumatera Utara', ['Pematangsiantar', 'siantar', 'pematang siantar']],
  ['Sumatera Utara', ['Tebing Tinggi']],
  ['Sumatera Utara', ['Sibolga']],
  [
    'Sumatera Utara',
    ['Padangsidimpuan', 'padang sidempuan', 'padangsidempuan'],
  ],
  ['Sumatera Utara', ['Nias', 'gunungsitoli']],
  ['Sumatera Utara', ['Kisaran', '?kisaran', 'asahan']],
  ['Sumatera Utara', ['Rantauprapat', 'labuhanbatu']],
  ['Sumatera Utara', ['Tanjungbalai', 'tanjung balai']],
  ['Sumatera Utara', ['Karo', 'kabanjahe', 'berastagi']],
  ['Sumatera Utara', ['Toba', 'balige', 'samosir']],
  ['Sumatera Barat', ['Padang', '?padang']],
  ['Sumatera Barat', ['Bukittinggi']],
  ['Sumatera Barat', ['Payakumbuh']],
  ['Sumatera Barat', ['Solok']],
  ['Sumatera Barat', ['Pariaman']],
  ['Sumatera Barat', ['Agam']],
  ['Sumatera Barat', ['Pasaman']],
  ['Sumatera Barat', ['Sawahlunto']],
  ['Riau', ['Pekanbaru', 'pku']],
  ['Riau', ['Dumai']],
  ['Riau', ['Siak']],
  ['Riau', ['Kampar', 'bangkinang']],
  ['Riau', ['Bengkalis', '?duri']],
  ['Riau', ['Indragiri', 'rengat', 'tembilahan']],
  ['Riau', ['Rokan Hilir', 'rokan hulu', 'bagan siapiapi']],
  ['Kepulauan Riau', ['Batam']],
  ['Kepulauan Riau', ['Tanjungpinang', 'tanjung pinang']],
  ['Kepulauan Riau', ['Karimun', 'tanjung balai karimun']],
  ['Kepulauan Riau', ['Bintan']],
  ['Kepulauan Riau', ['Natuna']],
  ['Kepulauan Riau', ['Anambas']],
  ['Jambi', ['Kota Jambi']],
  [
    'Jambi',
    [
      'Muaro Jambi',
      'muara bungo',
      'bungo',
      'sungai penuh',
      'kerinci',
      'merangin',
      'bangko',
      'sarolangun',
      'tebo',
    ],
  ],
  ['Sumatera Selatan', ['Palembang', 'plg']],
  ['Sumatera Selatan', ['Prabumulih']],
  ['Sumatera Selatan', ['Lubuklinggau', 'lubuk linggau']],
  ['Sumatera Selatan', ['Baturaja']],
  ['Sumatera Selatan', ['Lahat']],
  ['Sumatera Selatan', ['Pagar Alam', 'pagaralam']],
  ['Sumatera Selatan', ['Muara Enim']],
  ['Sumatera Selatan', ['Ogan Ilir', 'ogan komering']],
  ['Kepulauan Bangka Belitung', ['Pangkalpinang', 'pangkal pinang']],
  ['Kepulauan Bangka Belitung', ['Tanjung Pandan']],
  ['Bengkulu', ['Kota Bengkulu']],
  ['Bengkulu', ['Rejang Lebong', 'curup']],
  ['Lampung', ['Bandar Lampung', 'balam']],
  ['Lampung', ['Metro', '?metro']],
  ['Lampung', ['Pringsewu']],
  ['Lampung', ['Kotabumi']],
  ['Lampung', ['Kalianda']],
  // Kalimantan
  ['Kalimantan Barat', ['Pontianak', 'ptk']],
  ['Kalimantan Barat', ['Singkawang']],
  ['Kalimantan Barat', ['Ketapang']],
  ['Kalimantan Barat', ['Sintang']],
  ['Kalimantan Barat', ['Sambas']],
  ['Kalimantan Barat', ['Kapuas Hulu', 'putussibau']],
  ['Kalimantan Tengah', ['Palangka Raya', 'palangkaraya']],
  ['Kalimantan Tengah', ['Sampit', 'kotawaringin']],
  ['Kalimantan Tengah', ['Pangkalan Bun']],
  ['Kalimantan Tengah', ['Kuala Kapuas']],
  ['Kalimantan Selatan', ['Banjarmasin', 'bjm']],
  ['Kalimantan Selatan', ['Banjarbaru']],
  ['Kalimantan Selatan', ['Martapura']],
  ['Kalimantan Selatan', ['Kotabaru']],
  ['Kalimantan Selatan', ['Tanah Bumbu', 'batulicin']],
  [
    'Kalimantan Selatan',
    ['Barabai', 'amuntai', 'tabalong', 'tanjung tabalong'],
  ],
  ['Kalimantan Timur', ['Samarinda', 'smd']],
  ['Kalimantan Timur', ['Balikpapan', 'bpp']],
  ['Kalimantan Timur', ['Bontang']],
  ['Kalimantan Timur', ['Tenggarong', 'kutai kartanegara', 'kukar']],
  ['Kalimantan Timur', ['Penajam', 'ikn']],
  ['Kalimantan Timur', ['Sangatta', 'kutai timur']],
  ['Kalimantan Timur', ['Berau', 'tanjung redeb']],
  ['Kalimantan Utara', ['Tarakan']],
  ['Kalimantan Utara', ['Nunukan']],
  ['Kalimantan Utara', ['Tanjung Selor', 'bulungan']],
  ['Kalimantan Utara', ['Malinau']],
  // Sulawesi
  ['Sulawesi Selatan', ['Makassar', 'mks', 'makasar']],
  ['Sulawesi Selatan', ['Gowa', 'sungguminasa']],
  ['Sulawesi Selatan', ['Maros']],
  ['Sulawesi Selatan', ['Parepare', 'pare-pare', 'pare pare']],
  ['Sulawesi Selatan', ['Palopo']],
  ['Sulawesi Selatan', ['Bone', '?bone', 'watampone']],
  ['Sulawesi Selatan', ['Sinjai']],
  ['Sulawesi Selatan', ['Bulukumba']],
  ['Sulawesi Selatan', ['Pinrang']],
  ['Sulawesi Selatan', ['Sidrap', 'sidenreng rappang']],
  ['Sulawesi Selatan', ['Wajo', 'sengkang']],
  ['Sulawesi Selatan', ['Luwu', 'masamba', 'malili']],
  ['Sulawesi Selatan', ['Toraja', 'makale', 'rantepao']],
  ['Sulawesi Selatan', ['Takalar']],
  ['Sulawesi Selatan', ['Jeneponto']],
  ['Sulawesi Selatan', ['Selayar']],
  ['Sulawesi Utara', ['Manado', 'menado']],
  ['Sulawesi Utara', ['Bitung']],
  ['Sulawesi Utara', ['Tomohon']],
  ['Sulawesi Utara', ['Kotamobagu']],
  ['Sulawesi Utara', ['Minahasa']],
  ['Sulawesi Utara', ['Sangihe']],
  ['Gorontalo', ['Kota Gorontalo', 'limboto']],
  ['Sulawesi Tengah', ['Palu', '?palu']],
  ['Sulawesi Tengah', ['Poso']],
  ['Sulawesi Tengah', ['Luwuk', 'banggai']],
  ['Sulawesi Tengah', ['Tolitoli']],
  ['Sulawesi Tengah', ['Morowali']],
  ['Sulawesi Tengah', ['Parigi']],
  ['Sulawesi Barat', ['Mamuju']],
  ['Sulawesi Barat', ['Majene']],
  ['Sulawesi Barat', ['Polewali', 'polman']],
  ['Sulawesi Tenggara', ['Kendari']],
  ['Sulawesi Tenggara', ['Baubau', 'bau-bau', 'bau bau']],
  ['Sulawesi Tenggara', ['Kolaka']],
  ['Sulawesi Tenggara', ['Konawe']],
  ['Sulawesi Tenggara', ['Wakatobi']],
  ['Sulawesi Tenggara', ['Raha', '?muna']],
  // Maluku & Papua
  ['Maluku', ['Ambon']],
  ['Maluku', ['Tual']],
  ['Maluku', ['Masohi']],
  ['Maluku', ['Saumlaki']],
  ['Maluku', ['Seram', '?seram']],
  ['Maluku', ['Buru', '?buru']],
  ['Maluku Utara', ['Ternate']],
  ['Maluku Utara', ['Tidore', 'sofifi']],
  ['Maluku Utara', ['Halmahera', 'tobelo']],
  ['Papua', ['Jayapura', 'sentani']],
  ['Papua', ['Biak']],
  ['Papua', ['Sarmi']],
  ['Papua', ['Keerom']],
  ['Papua Selatan', ['Merauke']],
  ['Papua Tengah', ['Timika', 'mimika']],
  ['Papua Tengah', ['Nabire']],
  ['Papua Tengah', ['Paniai']],
  ['Papua Pegunungan', ['Wamena', 'jayawijaya']],
  ['Papua Barat', ['Manokwari']],
  ['Papua Barat', ['Fakfak']],
  ['Papua Barat', ['Kaimana']],
  ['Papua Barat', ['Bintuni', 'teluk bintuni']],
  ['Papua Barat Daya', ['Sorong']],
  ['Papua Barat Daya', ['Raja Ampat']],
];

/** Words that make an ambiguous place name a place: "di malang", "dari padang", "area solo". */
const PLACE_WORDS = [
  'di',
  'ke',
  'dari',
  'daerah',
  'area',
  'wilayah',
  'kota',
  'kab',
  'kabupaten',
  'kec',
  'kecamatan',
  'sekitar',
  'warga',
  'orang',
  'domisili',
  'lokasi',
  'regional',
  'region',
  'sinyal',
  'jaringan',
  'tinggal',
  'posisi',
];

export interface Place {
  province: string | null; // code, e.g. ID.JK
  provinceName: string | null;
  city: string | null;
  /** Client (Tri) area master: area when known, region when the name belongs to one region. */
  region: string | null;
  area: string | null;
}

interface Entry {
  re: RegExp;
  place: Place;
  len: number;
  /** First word of the name: the regex only runs when the text contains this word. */
  first: string;
}

const L = '\\p{L}\\p{N}'; // letters and digits: a name must not touch them
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = (alias: string) => escape(alias).replace(/\s+/g, '[\\s\\-]+');

function entry(
  provinceName: string,
  city: string | null,
  alias: string,
): Entry {
  const ambiguous = alias.startsWith('?');
  const name = ambiguous ? alias.slice(1) : alias;
  const before = ambiguous
    ? `(?:^|[^${L}])(?:${PLACE_WORDS.join('|')})\\.?\\s+`
    : `(?:^|[^${L}])`;
  return {
    re: new RegExp(`${before}${pattern(name)}(?![${L}])`, 'iu'),
    place: {
      province: PROVINCE_CODE[provinceName],
      provinceName,
      city,
      region: null,
      area: null,
    },
    len: name.length,
    first: name.toLowerCase().split(/[\s-]+/)[0],
  };
}

/** Lowercased words of a text, to skip names that cannot match (about 50× faster than running every regex). */
const wordsOf = (t: string) =>
  new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u));

/** Area master place names (area and MC names), most specific first. */
const TRI_ENTRIES: Entry[] = TRI_ALIASES.map((t) => {
  const a = t.area ? AREA_OF.get(t.area) : undefined;
  const e = entry(a?.province ?? 'DKI Jakarta', null, t.alias);
  e.place = {
    province: a?.province ? PROVINCE_CODE[a.province] : null,
    provinceName: a?.province ?? null,
    city: null,
    region: a?.region ?? t.region ?? null,
    area: t.area ?? null,
  };
  return e;
}).sort(
  (a, b) => Number(!!b.place.area) - Number(!!a.place.area) || b.len - a.len,
);

/** City display name (lowercased) -> the area master entry with that exact name, if any. */
const TRI_BY_NAME = new Map(
  TRI_ALIASES.map((t) => [t.alias.replace(/^\?/, ''), t] as const),
);

/** Cities before provinces, longer names first: "bandar lampung" wins over "lampung", "papua barat" over "papua". */
const ENTRIES: Entry[] = [
  ...CITIES.flatMap(([prov, [display, ...aliases]]) => {
    const plainDisplay = !aliases.some(
      (a) => a === `?${display.toLowerCase()}`,
    );
    const all = plainDisplay ? [display, ...aliases] : aliases;
    return all.map((a) =>
      entry(prov, display, a.startsWith('?') ? a : a.toLowerCase()),
    );
  }).sort((a, b) => b.len - a.len),
  ...Object.entries(PROVINCE_ALIASES)
    .flatMap(([prov, aliases]) => aliases.map((a) => entry(prov, null, a)))
    .sort((a, b) => b.len - a.len),
];

/**
 * First place named in the text, or null. Cities are preferred over a bare province name, since
 * they also give the province. Ambiguous names need a place word in front of them.
 */
export function detectPlace(text: string | null | undefined): Place | null {
  if (!text) return null;
  const t = text.slice(0, 4000);
  const base = detectCity(t);
  const tri = firstMatch(TRI_ENTRIES, t);
  // The area master names districts too (Cibitung, Serpong, Kelapa Gading), so it can be more precise.
  let region = tri?.region ?? null;
  let area = tri?.area ?? null;
  if (!area && base?.city) {
    const byCity = TRI_BY_NAME.get(base.city.toLowerCase());
    if (byCity) {
      area = byCity.area ?? null;
      region =
        (byCity.area ? AREA_OF.get(byCity.area)?.region : byCity.region) ??
        region;
    }
  }
  const provinceName = base?.provinceName ?? tri?.provinceName ?? null;
  if (!region && provinceName) region = PROVINCE_REGION[provinceName] ?? null;
  if (!base && !tri) return null;
  return {
    province: base?.province ?? tri?.province ?? null,
    provinceName,
    city: base?.city ?? null,
    region,
    area,
  };
}

/** Earliest match among entries (entries are sorted most specific first; ties go to the first). */
function firstMatch(entries: Entry[], t: string): Place | null {
  let best: { place: Place; at: number } | null = null;
  const words = wordsOf(t);
  for (const e of entries) {
    if (!words.has(e.first)) continue;
    const m = e.re.exec(t);
    if (!m) continue;
    if (!best) best = { place: e.place, at: m.index };
    else if (!!e.place.area === !!best.place.area && m.index < best.at)
      best = { place: e.place, at: m.index };
  }
  return best?.place ?? null;
}

/** Province + city from the province / city list. */
function detectCity(t: string): Place | null {
  let best: { place: Place; at: number } | null = null;
  const words = wordsOf(t);
  for (const e of ENTRIES) {
    if (!words.has(e.first)) continue;
    const m = e.re.exec(t);
    if (!m) continue;
    // A city anywhere beats a province; among the same kind, the earliest wins.
    if (!best) best = { place: e.place, at: m.index };
    else if (e.place.city && !best.place.city)
      best = { place: e.place, at: m.index };
    else if (!!e.place.city === !!best.place.city && m.index < best.at)
      best = { place: e.place, at: m.index };
  }
  return best?.place ?? null;
}

/** City names per province, for the manual location picker. */
export function citiesByProvince(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [prov, [display]] of CITIES) (out[prov] ??= []).push(display);
  return out;
}
