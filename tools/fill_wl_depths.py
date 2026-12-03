"""Fill in the total depth of water-level wells that the NM Unified Water Data API's water-level summary leaves blank.

Depth is what decides whether a nearby well is "of a similar depth" to a system's supply wells (the stand-in for the same
aquifer), so a blank depth means the well can't be compared. About 3,700 of the 12,600 water-level wells in the data file have
none in the water-level summary, but most of them have one somewhere else. Tried in this order; the first depth found is kept:

  1. NMBGMR well records (maps.nmt.edu, All Projects and     WellDepth, else HoleDepth, by point ID (NMBGMR wells)
     the Collaborative Water Level Network)
  2. the same API's chemistry summaries                        well_depth recorded with water-quality samples at the same well
  3. USGS Water Data API, monitoring locations                  well_constructed_depth, else hole_constructed_depth (USGS wells,
                                                                and ST2 wells named by their USGS site number)
  4. OSE Waters-to-Wells record named by NMBGMR              WellDepth_ft of the OSE well ID NMBGMR's record gives
  5. OSE Waters-to-Wells record at the same spot                WellDepth_ft of the OSE records within 5 m of the well, used only
                                                                when every such record with a depth agrees (5 ft or 5 %)
  6. OSE Waters-to-Wells record close by                      the same, within 30 m: many sites (most USGS ones) are located
                                                                only to the nearest second of latitude and longitude. Used only
                                                                when every OSE record within 30 m that has a depth agrees, and
                                                                labelled as the less certain match it is

A depth found this way is written into the well's well_depth_ft and its source into D['wl_depth_from'] (well index -> code), so
the page can say where it came from. Wells still without a depth stay blank: the page then leaves them out of "nearby wells of a
similar depth" unless asked to count them.

Run by build_water_systems.py, or on its own on the current data file (it changes nothing else):

    python tools/fill_wl_depths.py
"""
import json, math, os, sys, time, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nm_water_methods as NMW   # the rules shared by every NM water app
WEAVER = NMW.API_BASES[0] + '/collections'   # the Weaver address; get_json falls back to the old Cloud Run address
NMT = 'https://maps.nmt.edu/server/rest/services/Water/Water_Resources/MapServer/{}/query'   # 14 All Projects, 13 the network
W2W = 'https://gis.ose.nm.gov/server_s/rest/services/PODS/W2W_Well_PODs/MapServer/0/query'
USGS = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items'
SAME_SPOT_M = 5
CLOSE_M = 30       # USGS and other sites often located only to the nearest second (about 25-30 m)
CODES = {'cwln': 'NMBGMR well record', 'chem': 'water-quality record', 'usgs': 'USGS site record', 'ose_id': 'OSE well record (by its ID)',
         'ose_5m': 'OSE well record within 5 m', 'ose_30m': 'OSE well record within 30 m (less certain)'}


def get_json(url, params=None, data=None, tries=4):
    for t in range(tries):
        try:
            if data is not None:
                req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), method='POST')
            else:
                req = urllib.request.Request(url + ('?' + urllib.parse.urlencode(params) if params else ''))
            with urllib.request.urlopen(req, timeout=180) as r:
                j = json.load(r)
            if isinstance(j, dict) and j.get('error'):
                raise RuntimeError(j['error'])
            return j
        except Exception as e:
            if t == tries - 1:
                if url.startswith(NMW.API_BASES[0]):   # the Weaver address failed: try the old Cloud Run address once more
                    return get_json(NMW.API_BASES[1] + url[len(NMW.API_BASES[0]):], params, data, tries)
                raise
            print('  retry', url.split('/')[2], e, file=sys.stderr); time.sleep(3 * (t + 1))


def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) and x > 0 else None
    except (TypeError, ValueError):
        return None


def metres(lat1, lon1, lat2, lon2):
    c = math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lon2 - lon1) * 111320 * c, (lat2 - lat1) * 110570)


def agrees(a, b):
    return abs(a - b) <= max(5.0, 0.05 * max(a, b))


def apply(D, log=print):
    """Fill blank well depths in D (the parsed data file) in place. Returns {code: wells filled}."""
    wl, cols = D['wl'], D['wl_cols']
    I = {c: k for k, c in enumerate(cols)}
    di, si, ii, ni, lai, loi = I['well_depth_ft'], I['source'], I['id'], I['name'], I['lat'], I['lon']
    found = {k: v for k, v in (D.get('wl_depth_from') or {}).items()}
    miss = lambda: [i for i, r in enumerate(wl) if num(r[di]) is None]
    n0 = len(miss()); got = {k: 0 for k in CODES}
    log(f'  water-level wells without a depth: {n0} of {len(wl)}')

    def put(i, v, code):
        if num(wl[i][di]) is None and num(v):
            wl[i][di] = round(num(v), 1); found[str(i)] = code; got[code] += 1

    # 1. NMBGMR's own well records: by point ID; also the OSE well ID they give, for step 4
    ose_id = {}
    try:
        net = {}
        for layer in (13, 14):   # the network first, then All Projects (fills what the network leaves blank)
            off = 0
            while True:
                j = get_json(NMT.format(layer), {'where': '1=1', 'outFields': 'PointID,WellDepth,HoleDepth,OSEWellID', 'returnGeometry': 'false',
                                                 'resultOffset': off, 'resultRecordCount': 1000, 'f': 'json'})
                fs = j.get('features', [])
                for f in fs:
                    a = f['attributes']; k = str(a.get('PointID') or '').strip().upper(); o = net.setdefault(k, {})
                    for c in ('WellDepth', 'HoleDepth', 'OSEWellID'):
                        if o.get(c) in (None, '', 'X') and a.get(c) not in (None, ''): o[c] = a[c]
                if not fs or (not j.get('exceededTransferLimit') and len(fs) < 1000): break
                off += len(fs)
        for i in miss():
            if wl[i][si] != 'NMBGMR': continue
            a = net.get(str(wl[i][ii]).strip().upper())
            if not a: continue
            put(i, num(a.get('WellDepth')) or num(a.get('HoleDepth')), 'cwln')
            oid = str(a.get('OSEWellID') or '').strip().upper().replace(' ', '-')
            if num(wl[i][di]) is None and len(oid) > 2 and oid not in ('X', 'NA', 'N/A', 'NONE', 'UNKNOWN'): ose_id[i] = oid
        log(f'  NMBGMR well records: {got["cwln"]} filled ({len(net)} wells read, {len(ose_id)} more with an OSE well ID)')
    except Exception as e:
        log(f'  NMBGMR well records not reachable ({e}); skipped')

    # 2. chemistry summaries of the same API: the depth recorded with water-quality samples at the same well
    try:
        key = {}
        for i in miss(): key[(wl[i][si], str(wl[i][ii]))] = i
        colls = [c['id'] for c in get_json(WEAVER, {'f': 'json'})['collections'] if c['id'].endswith('_summary') and 'waterlevel' not in c['id']]
        for coll in colls:
            off = 0
            while key:
                j = get_json(f'{WEAVER}/{coll}/items', {'f': 'json', 'limit': 10000, 'offset': off, 'skipGeometry': 'true', 'properties': 'source,id,well_depth'})
                fs = j.get('features') or []
                for f in fs:
                    p = f['properties']; i = key.get((p.get('source'), str(p.get('id'))))
                    if i is not None and num(p.get('well_depth')):
                        put(i, p['well_depth'], 'chem'); key.pop((p.get('source'), str(p.get('id'))), None)
                if len(fs) < 10000: break
                off += 10000
        log(f'  water-quality records: {got["chem"]} filled ({len(colls)} summaries read)')
    except Exception as e:
        log(f'  water-quality summaries not reachable ({e}); skipped')

    # 3. USGS monitoring locations: USGS wells by their ID; ST2 wells named with a 15-digit USGS site number
    try:
        want = {}
        for i in miss():
            sid = str(wl[i][ii]); nm = str(wl[i][ni]).replace(' ', '')
            if sid.startswith('USGS-'): want.setdefault(sid, []).append(i)
            elif nm.isdigit() and len(nm) == 15: want.setdefault('USGS-' + nm, []).append(i)
        ids = list(want)
        for k in range(0, len(ids), 100):
            part = ids[k:k + 100]
            j = get_json(USGS, {'f': 'json', 'id': ','.join(part), 'properties': 'id,well_constructed_depth,hole_constructed_depth',
                                'skipGeometry': 'true', 'limit': 200})
            for f in j.get('features') or []:
                p = f['properties']; v = num(p.get('well_constructed_depth')) or num(p.get('hole_constructed_depth'))
                for i in want.get(p.get('id') or f.get('id'), []): put(i, v, 'usgs')
            time.sleep(0.3)
        log(f'  USGS site records: {got["usgs"]} filled ({len(ids)} looked up)')
    except Exception as e:
        log(f'  USGS Water Data API not reachable ({e}); skipped')

    # 4. the OSE well record NMBGMR names: its POD is the ID, or the ID with a -POD1 ... suffix (used when those agree)
    try:
        ids = sorted({v for i, v in ose_id.items() if num(wl[i][di]) is None})
        depth = {}
        for k in range(0, len(ids), 60):
            part = ids[k:k + 60]
            where = ' OR '.join(f"POD = '{p}' OR POD LIKE '{p}-%'" for p in (x.replace("'", "''") for x in part))
            j = get_json(W2W, data={'where': f'({where}) AND WellDepth_ft > 0', 'outFields': 'POD,WellDepth_ft', 'returnGeometry': 'false', 'f': 'json'})
            for f in j.get('features') or []:
                a = f['attributes']; pod = str(a['POD']).upper()
                for p in part:
                    if pod == p or pod.startswith(p + '-'): depth.setdefault(p, []).append(num(a['WellDepth_ft']))
        for i, p in ose_id.items():
            ds = [d for d in depth.get(p, []) if d]
            if ds and all(agrees(ds[0], d) for d in ds): put(i, ds[0], 'ose_id')
        log(f'  OSE records named by NMBGMR: {got["ose_id"]} filled')
    except Exception as e:
        log(f'  OSE Waters-to-Wells not reachable ({e}); skipped')

    # 5 and 6. OSE records at the same spot (5 m), then close by (30 m), used only when every one with a depth agrees
    for reach, code in ((SAME_SPOT_M, 'ose_5m'), (CLOSE_M, 'ose_30m')):
        try:
            left = miss()
            for k in range(0, len(left), 80):
                part = left[k:k + 80]
                geom = {'points': [[wl[i][loi], wl[i][lai]] for i in part], 'spatialReference': {'wkid': 4326}}
                j = get_json(W2W, data={'where': 'WellDepth_ft > 0', 'geometry': json.dumps(geom), 'geometryType': 'esriGeometryMultipoint',
                                        'inSR': 4326, 'outSR': 4326, 'spatialRel': 'esriSpatialRelIntersects', 'distance': reach + 2,
                                        'units': 'esriSRUnit_Meter', 'outFields': 'POD,WellDepth_ft', 'returnGeometry': 'true', 'f': 'json'})
                pods = [(f['geometry']['y'], f['geometry']['x'], num(f['attributes'].get('WellDepth_ft'))) for f in j.get('features') or [] if f.get('geometry')]
                for i in part:
                    near = sorted((metres(wl[i][lai], wl[i][loi], y, x), d) for y, x, d in pods if d)
                    near = [n for n in near if n[0] <= reach]
                    if near and all(agrees(near[0][1], d) for _, d in near): put(i, near[0][1], code)
            log(f'  OSE records within {reach} m: {got[code]} filled')
        except Exception as e:
            log(f'  OSE Waters-to-Wells not reachable ({e}); skipped')

    D['wl_depth_from'] = found
    D['wl_depth_codes'] = CODES
    log(f'  depths filled: {n0 - len(miss())} of {n0}; still unknown: {len(miss())}')
    return got


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, '..', 'data', 'water-systems.js')
    txt = open(path, encoding='utf-8').read()
    head, body = txt.split('["systems"] = ', 1)
    D = json.loads(body.rstrip().rstrip(';'))
    apply(D)
    js = json.dumps(D, separators=(',', ':'), ensure_ascii=False)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(head + '["systems"] = ' + js + ';\n')
    print(f'wrote {path}: {len(js) / 1e6:.2f} MB')
    sys.path.insert(0, here)
    try:
        from build_water_systems import stamp_index
        stamp_index(os.path.join(here, '..'), 'water-systems.js')
    except Exception as e:
        print('  bump the ?v= tag of data/water-systems.js in index.html by hand:', e, file=sys.stderr)


if __name__ == '__main__':
    main()
