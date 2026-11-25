"""Place each system in a county and a HUC-10 watershed, for the Area & search choices. Run by build_water_systems.py at its end,
or on its own:

    python tools/build_areas.py

Each system is placed by the middle of its supply wells. County boundaries come from Esri's county layer and HUC-10 boundaries
from the USGS Watershed Boundary Dataset (both live, public). Writes into data/water-systems.js: each system's `fips` and `huc10`,
and `area_names` (county and HUC-10 names). Boundaries rarely change, so this needs no regular updating.
"""
import json, os, sys, urllib.parse, urllib.request

COUNTIES = ('https://services3.arcgis.com/btGPJYeJkAc5Bpuh/ArcGIS/rest/services/Counties/FeatureServer/0/query'
            '?where=GEOID+LIKE+%2735%25%27&outFields=NAME,GEOID&outSR=4326&f=geojson&geometryPrecision=5')
HUC10 = 'https://hydrowfs.nationalmap.gov/arcgis/rest/services/wbd/MapServer/5/query?'


def huc10_features():
    # in pages: the service fails on all of New Mexico's HUC-10s at once
    out, off = [], 0
    while True:
        j = fetch(HUC10 + urllib.parse.urlencode({'where': "states LIKE '%NM%'", 'outFields': 'huc10,name', 'outSR': 4326, 'f': 'geojson',
                                                   'geometryPrecision': 5, 'maxAllowableOffset': 0.0002, 'orderByFields': 'huc10',
                                                   'resultOffset': off, 'resultRecordCount': 50}))
        fs = j.get('features', []); out += fs
        if len(fs) < 50: return out
        off += len(fs)


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'small-water-systems-build'})
    for t in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                j = json.load(r)
            if j.get('error'): raise RuntimeError(j['error'])
            return j
        except Exception as e:
            if t == 3: raise
            print('  retry', url.split('/')[2], e, file=sys.stderr)


def rings_of(geom):
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    return [r for p in polys for r in p]


def inside(x, y, rings):
    c = False
    for r in rings:
        j = len(r) - 1
        for i in range(len(r)):
            xi, yi = r[i][0], r[i][1]; xj, yj = r[j][0], r[j][1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
            j = i
    return c


def areas(features, key, name):
    out = []
    for f in features:
        if not f.get('geometry'): continue
        rings = rings_of(f['geometry'])
        xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
        out.append((str(f['properties'][key]), f['properties'][name], (min(xs), min(ys), max(xs), max(ys)), rings))
    return out


def find(areas_, x, y):
    for code, name, b, rings in areas_:
        if b[0] <= x <= b[2] and b[1] <= y <= b[3] and inside(x, y, rings): return code, name
    return None, None


def apply(D):
    print('Counties and HUC-10 watersheds…')
    cty = areas(fetch(COUNTIES)['features'], 'GEOID', 'NAME')
    hucs = areas(huc10_features(), 'huc10', 'name')
    if len(cty) < 33 or len(hucs) < 400:
        raise RuntimeError(f'only {len(cty)} counties and {len(hucs)} HUC-10s came back; not placing systems')
    names = {}
    for s in D['systems']:
        x = sum(w['lon'] for w in s['wells']) / len(s['wells']); y = sum(w['lat'] for w in s['wells']) / len(s['wells'])
        f, fn = find(cty, x, y); h, hn = find(hucs, x, y)
        s['fips'], s['huc10'] = f, h
        if f: names[f] = fn + ' County'
        if h: names[h] = hn + ' (HUC-10 ' + h + ')'
    D['area_names'] = names
    n_h = sum(1 for s in D['systems'] if s.get('huc10')); n_c = sum(1 for s in D['systems'] if s.get('fips'))
    print(f'  {n_c} systems placed in a county, {n_h} in a HUC-10')
    return D


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    data = os.path.join(here, '..', 'data', 'water-systems.js')
    text = open(data, encoding='utf-8').read()
    head, body = text.split('["systems"] = ', 1)
    D = apply(json.loads(body.rstrip().rstrip(';')))
    D.pop('usdm_last', None)
    with open(data, 'w', encoding='utf-8') as fh:
        fh.write(head + '["systems"] = ' + json.dumps(D, separators=(',', ':'), ensure_ascii=False) + ';\n')
    sys.path.insert(0, here)
    from build_water_systems import stamp_index
    stamp_index(os.path.join(here, '..'), 'water-systems.js')


if __name__ == '__main__':
    main()
