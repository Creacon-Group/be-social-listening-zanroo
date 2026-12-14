# Generates src/modules/locations/tri-areas.ts from the client's Area_Map.xlsx (Circle > Region > Area > MC).
import openpyxl, json, re, sys, collections
src, out = sys.argv[1], sys.argv[2]
ws = openpyxl.load_workbook(src).worksheets[0]
rows = [r[1:] for r in ws.iter_rows(min_row=3, values_only=True) if r[1]]

PROV = {  # area -> province (from the area's MC names)
 'KAB BEKASI':'Jawa Barat','KARAWANG':'Jawa Barat','KOTA BEKASI':'Jawa Barat','CENTRAL NORTH JAKARTA':'DKI Jakarta','EAST JAKARTA':'DKI Jakarta',
 'SOUTH JAKARTA DEPOK':None,'WEST JAKARTA':'DKI Jakarta','BOGOR EAST':'Jawa Barat','BOGOR WEST':'Jawa Barat','CIANJUR SELATAN':'Jawa Barat',
 'CIANJUR UTARA':'Jawa Barat','SUKABUMI BARAT':'Jawa Barat','SUKABUMI TIMUR':'Jawa Barat','KOTA TANGERANG':'Banten','KOTA TANGERANG SELATAN':'Banten',
 'PANDEGLANG LEBAK':'Banten','SERANG CILEGON':'Banten','TANGERANG':'Banten',
 'BALI BARAT':'Bali','BALI TIMUR':'Bali','FLORES BARAT':'Nusa Tenggara Timur','FLORES TIMUR':'Nusa Tenggara Timur','LOMBOK BARAT':'Nusa Tenggara Barat',
 'LOMBOK TIMUR':'Nusa Tenggara Barat','SUMBA':'Nusa Tenggara Timur','SUMBAWA':'Nusa Tenggara Barat','TIMOR SELATAN':'Nusa Tenggara Timur','TIMOR UTARA':'Nusa Tenggara Timur',
 'SLEMAN':'DI Yogyakarta','YOGYAKARTA':'DI Yogyakarta',
 'KOTAMOBAGU':'Sulawesi Utara','MANADO':'Sulawesi Utara','GORONTALO':'Gorontalo','MALUKU':'Maluku','NORTH MALUKU':'Maluku Utara','PAPUA':None,'WEST PAPUA':None,
 'KENDARI':'Sulawesi Tenggara','LUWUK':'Sulawesi Tengah','MOROWALI':'Sulawesi Tengah','PALU':'Sulawesi Tengah','MAMUJU':'Sulawesi Barat',
 'PALANGKARAYA':'Kalimantan Tengah','PANGKALANBUN':'Kalimantan Tengah','SAMPIT':'Kalimantan Tengah','TARAKAN':'Kalimantan Utara',
 'BALIKPAPAN':'Kalimantan Timur','SAMARINDA':'Kalimantan Timur','SANGATTA':'Kalimantan Timur',
 'BATAM':'Kepulauan Riau','PADANG':'Sumatera Barat','BUKITTINGGI':'Sumatera Barat','SOLOK':'Sumatera Barat','DUMAI':'Riau','KAMPAR':'Riau','PEKANBARU':'Riau',
 'BATANGHARI':'Jambi','BUNGO':'Jambi','JAMBI':'Jambi','BANDA ACEH':'Aceh','LHOKSEUMAWE':'Aceh','MEULABOH':'Aceh',
 'BANGKA BELITUNG':'Kepulauan Bangka Belitung','BENGKULU SELATAN':'Bengkulu','BENGKULU UTARA':'Bengkulu',
}
REGION_PROV = {'WEST JAVA':'Jawa Barat','CENTRAL JAVA':'Jawa Tengah','EAST JAVA':'Jawa Timur','SULAWESI':'Sulawesi Selatan',
 'WESTERN KALIMANTAN':'Kalimantan Barat','EASTERN KALIMANTAN':'Kalimantan Selatan','NORTH SUMATERA':'Sumatera Utara',
 'SOUTH SUMATERA':None,'CENTRAL SUMATERA':None}
LAMPUNG = {'BANDAR LAMPUNG','KOTA AGUNG','KOTA BUMI','METRO - LAMPUNG TENGAH','SRIBAWONO','TULANG BAWANG'}

DIR_EN = {'NORTH','SOUTH','EAST','WEST','CENTRAL','INNER','OUTER','SOUTHEAST','SOUTHWEST'}
DIR_ID = {'BARAT','TIMUR','UTARA','SELATAN','TENGAH','KOTA','KAB','DAYA'}
def base(name):
    w = name.replace('MC-', '').replace('-', ' ').split()
    w = [x for x in w if x not in DIR_EN]
    while len(w) > 1 and w[-1] in DIR_ID: w = w[:-1]
    while len(w) > 1 and w[0] in ('KOTA', 'KAB'): w = w[1:]
    return ' '.join(w).lower()

# Words that are also ordinary words or very common village names: only after a place word.
AMBIG = set('''raya taman perak pare wates papar jetis ploso tanjung babat alok benteng komodo muna buton perdagangan metro natar tanggul
genteng tual kuta batu solo bone banjar padang medan malang tegal pati kudus batang waru mekarsari madina mentok betung manna sidomulyo
landak lombok gerung soe malaka sandai manis mata pekalongan sukamulya karang tengah bangil jambi sampang ende sigi tapin koba sakra selong
praya jetis rajabasa melak alas pare pemangkat serang kuningan palu lahat pesisir sukaraja sukarame kisaran seram buru duri bima'''.split()) - {'jambi'}
# Too generic to use as a place name at all.
SKIP = {'aceh raya','raya','medan baru','medan maritim','medan metropolis','medan selatan','medan perjuangan','medan petisah','kapuas inner','kapuas outer',
 'palangkaraya inner','palangkaraya outer','pekalongan kab','semarang kota','tegal kota','pekalongan kota','jember kota','malang kota','samarinda kota',
 'banyumas','sungai pinang','agung','bumi','ilir','mojo','tubo','lima puluh','banyubondo','gresmo','mangaju','panpas',
 'pocilegung','majakuning','jemajang','bediri'}

areas = collections.OrderedDict()
for circle, region, area, _, mc in rows:
    a = areas.setdefault(area, {'circle': circle, 'region': region, 'area': area, 'mcs': []})
    a['mcs'].append(mc.replace('MC-', '').strip())
for a in areas.values():
    p = PROV.get(a['area'], 'X')
    if p == 'X':
        p = 'Lampung' if a['area'] in LAMPUNG else REGION_PROV.get(a['region'])
        if a['region'] == 'SOUTH SUMATERA' and p is None: p = 'Sumatera Selatan'
        if a['region'] == 'CENTRAL SUMATERA' and p is None: p = None
    a['province'] = p

alias_areas = collections.defaultdict(set)
for a in areas.values():
    names = {base(a['area'])} | {base(m) for m in a['mcs']}
    if a['area'] == 'METRO - LAMPUNG TENGAH': names |= {'lampung tengah'}
    for n in names:
        if len(n) < 4 or n in SKIP: continue
        alias_areas[n].add(a['area'])

aliases = []
for n, owners in sorted(alias_areas.items()):
    regions = {areas[o]['region'] for o in owners}
    entry = {'alias': ('?' if n in AMBIG else '') + n}
    if len(owners) == 1: entry['area'] = next(iter(owners))
    elif len(regions) == 1: entry['region'] = next(iter(regions))
    else: continue
    aliases.append(entry)

data = [{k: a[k] for k in ('circle', 'region', 'area', 'province')} | {'mcs': a['mcs']} for a in areas.values()]
ts = f'''/**
 * Indosat (Tri) internal area master: Circle > Region > Area > MC (micro cluster), from the client's
 * Area_Map.xlsx (734 MCs). Generated by scripts/gen-tri-areas.py; edit the spreadsheet, not this file.
 * province = the province most of the area lies in (null when it spans several).
 */
export interface TriArea {{
  circle: string;
  region: string;
  area: string;
  province: string | null;
  mcs: string[];
}}

export const TRI_AREAS: TriArea[] = {json.dumps(data, indent=2)};

/**
 * Place names (area and MC names without the direction suffixes) -> area, or region when the name
 * belongs to several areas of one region. A leading "?" marks names that are also ordinary words.
 */
export const TRI_ALIASES: {{ alias: string; area?: string; region?: string }}[] = {json.dumps(aliases, indent=2)};
'''
open(out, 'w').write(ts)
print(len(data), 'areas', len(aliases), 'aliases', 'no province:', [a['area'] for a in data if not a['province']])
