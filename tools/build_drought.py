"""Writes data/usdm.js: the U.S. Drought Monitor's weekly history (2000 on) for New Mexico, every NM county and the HUC-10
watersheds the systems sit in. The page uses it for the Drought Monitor card on the Drought tab, the drought-week shading on
the hydrograph and the Drought Monitor line in the status.

    python tools/build_drought.py                 bring the file up to the latest weekly map
    python tools/build_drought.py --seed DIR      start the HUC-10 history from the Drought vs Groundwater dashboard's files
                                                  (DIR is its site folder, holding assets/usdm-data.js and usdm-huc10.js)

It runs by itself every Friday on GitHub (.github/workflows/drought.yml), the day after the Drought Monitor's Thursday release, and
commits the new file only when there is a new week, so nobody has to update it by hand. It needs `pip install shapely pyproj`.

Where the figures come from (all public, no key):
  - New Mexico and the counties: the Drought Monitor's own statistics service (usdmdataservices.unl.edu), percent of area in
    D0-D4, D1-D4, D2-D4, D3-D4 and D4 each week. The whole history is fetched again on every run, so a revised week is picked up.
  - HUC-10s: the service has no watershed figures, so each new week's Drought Monitor map (droughtmonitor.unl.edu GeoJSON) is laid
    over the HUC-10 boundaries (USGS Watershed Boundary Dataset), each cut to New Mexico (Census TIGERweb), and the share of the
    watershed's New Mexico area in each category is measured on an equal-area projection (EPSG:5070). Weeks already in the file are
    kept. This is the dashboard's measure: on weeks both have, the two agree within 0.3 points for most watersheds and within
    about 4 points for all (the dashboard measured on a grid).
A HUC-10 that is new to the systems and has no history yet is left out (the page then offers the county); --seed or a one-off
backfill is needed for it.

Stored as gzip + base64 JSON: {first, last, n, h10_last, h10_n, names, c}, where c[area] is five columns (D0+ ... D4), each the
week-to-week changes of percent area x 10.
"""
import argparse, base64, datetime as dt, gzip, itertools, json, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
FIRST = '2000-01-04'
STATS = 'https://usdmdataservices.unl.edu/api/{kind}/GetDroughtSeverityStatisticsByAreaPercent?'
MAP = 'https://droughtmonitor.unl.edu/data/json/usdm_{ymd}.json'
WBD = 'https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/5/query?'
STATE = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0/query?'
NM_FIPS = sorted(['35%03d' % i for i in range(1, 62, 2)] + ['35006', '35028'])   # the 33 counties (Cibola and Los Alamos have even codes)


def get(url, tries=5, raw=False):
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'nm-small-water-systems-drought', 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=300) as r:
                b = r.read()
                return b if raw else json.loads(b)
        except Exception as e:
            if t == tries - 1: raise
            print(f'  retry {t + 1} ({e}) {url[:90]}', file=sys.stderr); time.sleep(5 * (t + 1))


def unpack_b64(text, name):
    return json.loads(gzip.decompress(base64.b64decode(re.search(name + r' = "([^"]*)"', text).group(1))))


def decode(cols):
    return [[v / 10 for v in itertools.accumulate(col)] for col in cols]


def encode(cols):
    out = []
    for col in cols:
        prev, d = 0, []
        for v in col:
            q = int(round(v * 10)); d.append(q - prev); prev = q
        out.append(d)
    return out


def week_index(date):
    return (dt.date.fromisoformat(date) - dt.date.fromisoformat(FIRST)).days // 7


def stats_series(kind, aoi, end):
    """One area's weekly cumulative percents [D0+..D4] from FIRST to `end`, from the Drought Monitor statistics service."""
    q = urllib.parse.urlencode({'aoi': aoi, 'startdate': '1/1/2000', 'enddate': f'{end.month}/{end.day}/{end.year}', 'statisticsType': 1})
    rows = get(STATS.format(kind=kind) + q)
    if not rows: raise RuntimeError(f'no Drought Monitor figures for {aoi}')
    by = {r['mapDate'][:10]: [float(r[k]) for k in ('d0', 'd1', 'd2', 'd3', 'd4')] for r in rows}
    last = max(by); n = week_index(last) + 1
    cols, miss, prev = [[] for _ in range(5)], 0, [0.0] * 5
    for i in range(n):
        d = (dt.date.fromisoformat(FIRST) + dt.timedelta(weeks=i)).isoformat()
        v = by.get(d)
        if v is None: miss += 1; v = prev   # a missing week (none so far) repeats the week before
        for k in range(5): cols[k].append(v[k])
        prev = v
    if miss: print(f'  note: {aoi} lacks {miss} weeks; each repeats the week before', file=sys.stderr)
    return last, cols


def huc_shapes(hucs):
    """HUC-10 polygons from the Watershed Boundary Dataset, cut to New Mexico and projected to equal-area metres."""
    from shapely.geometry import shape
    from shapely.ops import transform
    from pyproj import Transformer
    tf = Transformer.from_crs(4326, 5070, always_xy=True).transform
    st = get(STATE + urllib.parse.urlencode({'where': "STATE='35'", 'outFields': 'STATE', 'outSR': 4326, 'f': 'geojson', 'geometryPrecision': 6}))
    nm = transform(tf, shape(st['features'][0]['geometry'])).buffer(0)
    out, hucs, ext = {}, sorted(hucs), [180, 90, -180, -90]
    for i in range(0, len(hucs), 40):
        where = 'huc10 IN (' + ','.join("'" + h + "'" for h in hucs[i:i + 40]) + ')'
        j = get(WBD + urllib.parse.urlencode({'where': where, 'outFields': 'huc10', 'outSR': 4326, 'f': 'geojson', 'geometryPrecision': 6}))
        for f in j['features']:
            g0 = shape(f['geometry']); b = g0.bounds
            ext = [min(ext[0], b[0]), min(ext[1], b[1]), max(ext[2], b[2]), max(ext[3], b[3])]
            g = transform(tf, g0).buffer(0).intersection(nm)
            h = f['properties']['huc10']; out[h] = out[h].union(g) if h in out else g
    return {h: g for h, g in out.items() if g.area > 0}, ext


def map_percents(date, shapes, ext):
    """The share of each HUC-10 in D0+ .. D4 on one weekly map (cumulative, as the statistics service gives it)."""
    from shapely.geometry import shape, box
    from shapely.ops import transform, unary_union
    from pyproj import Transformer
    tf = Transformer.from_crs(4326, 5070, always_xy=True).transform
    j = get(MAP.format(ymd=date.replace('-', '')))
    nm = box(ext[0] - 0.1, ext[1] - 0.1, ext[2] + 0.1, ext[3] + 0.1)   # the watersheds' extent and a margin, to keep the overlay small
    by = {}
    for f in j['features']:
        g = shape(f['geometry']).buffer(0).intersection(nm)
        if not g.is_empty: by.setdefault(int(f['properties']['DM']), []).append(transform(tf, g))
    cum = [unary_union([g for k2, gs in by.items() if k2 >= k for g in gs]) for k in range(5)]
    return {h: [0.0 if c.is_empty else min(100.0, c.intersection(s).area / s.area * 100) for c in cum] for h, s in shapes.items()}


def run(seed=None):
    path = os.path.join(ROOT, 'data', 'usdm.js')
    body = open(os.path.join(ROOT, 'data', 'water-systems.js'), encoding='utf-8').read().split('["systems"] = ', 1)[1]
    D = json.loads(body.rstrip().rstrip(';'))
    names = dict(D.get('area_names', {}), NM='New Mexico')
    if seed:
        old = unpack_b64(open(os.path.join(seed, 'assets', 'usdm-huc10.js'), encoding='utf-8').read(), 'USDM_H10_B64')
        h10 = {k: decode(v) for k, v in old['c'].items()}
    elif os.path.exists(path):
        old = unpack_b64(open(path, encoding='utf-8').read(), r'\["usdm_b64"\]')
        h10 = {k: decode(v)[:old['h10_n']] for k, v in old['c'].items() if len(k) == 10}
    else:
        sys.exit('data/usdm.js is missing: start it with --seed (the Drought vs Groundwater dashboard\'s site folder)')
    h10_n = min((len(v[0]) for v in h10.values()), default=0)
    h10 = {k: [col[:h10_n] for col in v] for k, v in h10.items()}

    # New Mexico and every county, the whole history, from the statistics service
    today = dt.date.today()
    c, last = {}, None
    last, c['NM'] = stats_series('StateStatistics', '35', today)
    for f in NM_FIPS:
        l2, c[f] = stats_series('CountyStatistics', f, today)
        if l2 != last: raise RuntimeError(f'{f} ends {l2}, New Mexico {last}')
    n = week_index(last) + 1
    print(f'  New Mexico and {len(NM_FIPS)} counties: weeks {FIRST} to {last}')

    # HUC-10s: lay each new weekly map over the watersheds
    want = {s['huc10'] for s in D['systems'] if s.get('huc10')}
    lost = sorted(want - set(h10))
    if lost: print(f'  note: {len(lost)} HUC-10s have no history yet and are left out: {", ".join(lost[:8])}', file=sys.stderr)
    keep = sorted(set(h10) & want) or sorted(h10)
    if h10_n < n:
        shapes, ext = huc_shapes(keep)
        missing = sorted(set(keep) - set(shapes))
        if missing: raise RuntimeError(f'no boundary for HUC-10s {missing[:5]}')
        for i in range(h10_n, n):
            date = (dt.date.fromisoformat(FIRST) + dt.timedelta(weeks=i)).isoformat()
            p = map_percents(date, shapes, ext)
            for h in keep:
                for k in range(5): h10[h][k].append(round(p[h][k], 1))
            print(f'  HUC-10s: added {date}')
        h10_n = n
    h10_last = (dt.date.fromisoformat(FIRST) + dt.timedelta(weeks=h10_n - 1)).isoformat()
    for h in keep: c[h] = h10[h]

    out = {'first': FIRST, 'last': last, 'n': n, 'h10_last': h10_last, 'h10_n': h10_n,
           'names': {k: names.get(k, k) for k in sorted(c)}, 'c': {k: encode(c[k]) for k in sorted(c)}}
    b64 = base64.b64encode(gzip.compress(json.dumps(out, separators=(',', ':')).encode(), 9, mtime=0)).decode()
    text = ('/* generated by tools/build_drought.py from the U.S. Drought Monitor - do not edit */\n'
            '(window.SWS_DATA = window.SWS_DATA || {})["usdm_b64"] = "' + b64 + '";\n')
    if os.path.exists(path) and open(path, encoding='utf-8').read() == text:
        print('  no change: data/usdm.js already holds the latest week'); return False
    with open(path, 'w', encoding='utf-8', newline='\n') as fh: fh.write(text)
    sys.path.insert(0, HERE)
    from build_water_systems import stamp_index
    stamp_index(ROOT, 'usdm.js')
    print(f'  {len(c)} areas, weeks {FIRST} to {last} (HUC-10s to {h10_last}); data/usdm.js {len(b64) / 1e6:.2f} MB')
    return True


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--seed', help='the Drought vs Groundwater dashboard site folder, to start the HUC-10 history from')
    run(ap.parse_args().seed)
