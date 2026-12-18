"""Build data/water-systems.js for the NM Small Water Systems Drought Tool: small community water systems, their wells, each
well's own OSE record and metered pumping, and the water-level wells at and around each system.

usage:  python tools/build_water_systems.py [--harvest ../OSE_Meter_Harvester/OSE_statewide] [--out data/water-systems.js] [--max-pop N] [--force]

Every public water system in NMED's active source layers is included (all types and sizes); the page narrows the list to the
project's scope (community systems of up to 3,300 people, EPA's very small and small classes) by default. --max-pop limits the file.

Reads (live, all public):
  NMED Drinking Water Bureau sources        community systems and their wells / springs (location, depth, static level)
  OSE Waters-to-Wells well PODs (W2W)       well records near each source: owner, use, depth, screens, PLSS-located flag
  OSE New Mexico Public Water Systems       service-area outlines (by PWS ID)
  NMBGMR Collaborative Water Level Network  OSE well ID of each network well (links an OSE record to a water-level well by ID)
  NM Unified Water Data API (Weaver)        every water-level well (summary) and its trend; the page fetches readings live
  Esri counties, USGS Watershed Boundary   the county and HUC-10 each system sits in (tools/build_areas.py)
  NMBGMR, USGS, OSE records                 depths of water-level wells the water-level summary leaves blank (tools/fill_wl_depths.py)
  NMBGMR, USGS records                      the geologic unit (aquifer) of water-level and supply wells (tools/fill_geology.py)
Reads (from the meter harvester, run on your own computer because OSE blocks cloud servers):
  annual_diversion_by_pod.csv               metered pumping per POD per OSE accounting year (diversion meters only)
  anomalies.csv, readings.csv, meters.csv   the harvester's meter-reading screening: flagged readings and cleaned totals
                                            (tools/pumping_qc.py; also runs on its own after a new harvest)
  perforations.csv                          screen intervals per POD (fills W2W gaps)

The build stops, leaving the old data file in place, when a source fails or the counts drop sharply from the last build
(more than DROP_LIMIT); --force writes the file anyway.

How a source is matched to its own OSE well record (see MATCH_M, CONFIRM_M, the depth test):
  1. an OSE record within MATCH_M (5 m): the same well by location
  2. else an OSE record within CONFIRM_M (250 m) whose owner names the system AND whose well depth agrees with NMED's
     (within 5 ft or 5 %): the same well, with the two agencies' coordinates apart (many OSE records are located by PLSS section)
  3. anything else nearby is listed as an unconfirmed candidate; the page lets you accept or reject it
Tested on all small community systems: pairs within 5 m agree on owner and depth 48 % of the time and on neither only 6 %;
past 25 m distance alone mostly finds other wells; owner and depth both agreeing by chance happens for 1 % of pairs 250-500 m apart.
"""
import argparse, csv, datetime, json, math, os, re, sys, time, urllib.parse, urllib.request

MATCH_M = 5          # distance alone
CONFIRM_M = 250      # with owner name and well depth both agreeing
CAND_M = 250         # unconfirmed candidates: every one up to this distance is listed
OWN_M = 5            # a water-level well this close to a source is that source
NEAR_MI = 5          # every water-level well within this distance of a system is kept (the page offers 1-5 mi); no count limit
MAX_MB = 15           # upper limit for the data file (GitHub Pages and loading from disk)
DROP_LIMIT = 0.15     # stop when a count falls by more than this against the last build
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nm_water_methods as NMW   # the rules shared by every NM water app
WEAVER = NMW.API_BASES[0] + '/collections'   # the Weaver address; get_json falls back to the old Cloud Run address
NMED = 'https://mercator.env.nm.gov/server/rest/services/dwb/drinking_water_sources/FeatureServer'
W2W = 'https://gis.ose.nm.gov/server_s/rest/services/PODS/W2W_Well_PODs/MapServer/0/query'
OSE_PWS = 'https://services2.arcgis.com/qXZbWTdPDbTjl7Dy/arcgis/rest/services/New_Mexico_Public_Water_Systems/FeatureServer/0/query'
CWLN = 'https://maps.nmt.edu/server/rest/services/Water/Water_Resources/MapServer/13/query'
# mutual domestic water consumers and water users associations, by name (the same rule as js/app.js)
MDW_RE = re.compile(r'\b(MDWCA|MDWA|MDWUA|MDWC|MDW|MUTUAL|WUA|DWCA|MDWSA|MDWCSWA)\b|MUTUAL DOMESTIC|WATER USERS?\W+(ASSOCIATION|ASSOC|ASSN)\b|DOMESTIC WATER CONSUMERS', re.I)
STOP = set('MDWCA MUTUAL DOMESTIC WATER CONSUMERS CONSUMER ASSOCIATION ASSN AND SEWAGE WORKS MDWA MDWUA INC THE MDWC WUA DWCA SYSTEM SYSTEMS '
           'COMMUNITY COMPANY UTILITY UTILITIES CORP CITY TOWN VILLAGE COUNTY ESTATES PARK SUBDIVISION SERVICE SERVICES ASSOC CORPORATION '
           'DISTRICT ACRES HOMEOWNERS USERS COOP COOPERATIVE AUTHORITY REGIONAL NEW MEXICO SANITATION'.split())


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


def query_all(url, where, fields, geom=False, out_sr=4326, page=1000):
    out, off = [], 0
    while True:
        j = get_json(url, {'where': where, 'outFields': fields, 'returnGeometry': 'true' if geom else 'false', 'outSR': out_sr,
                           'resultOffset': off, 'resultRecordCount': page, 'orderByFields': 'OBJECTID', 'f': 'json'})
        fs = j.get('features', []); out += fs
        if not fs or (not j.get('exceededTransferLimit') and len(fs) < page):
            return out
        off += len(fs)


def metres(lat1, lon1, lat2, lon2):
    c = math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lon2 - lon1) * 111320 * c, (lat2 - lat1) * 110570)


def tokens(s, stop=STOP):
    return {t for t in re.findall(r'[A-Z]+', str(s or '').upper()) if t not in stop and len(t) > 3}


def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def depth_agrees(a, b):
    return a is not None and b is not None and a > 0 and b > 0 and abs(a - b) <= max(5.0, 0.05 * a)


def simplify(pts, tol):
    """Douglas-Peucker on one ring of [lon, lat]. A closed ring is split at its point farthest from the start (measured from a
    line whose two ends are the same point, every distance would be zero and the whole ring would be dropped)."""
    if len(pts) < 4:
        return pts
    if pts[0] == pts[-1]:
        m = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
        if 0 < m < len(pts) - 1:
            return simplify(pts[:m + 1], tol) + simplify(pts[m:], tol)[1:]
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop(); (x1, y1), (x2, y2) = pts[a], pts[b]; dmax, imax = 0, None
        for i in range(a + 1, b):
            x0, y0 = pts[i]; dx, dy = x2 - x1, y2 - y1
            d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / (math.hypot(dx, dy) or 1e-12)
            if d > dmax: dmax, imax = d, i
        if imax is not None and dmax > tol:
            keep[imax] = True; stack += [(a, imax), (imax, b)]
    return [p for p, k in zip(pts, keep) if k]


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--harvest', default=os.path.join(here, '..', '..', 'OSE_Meter_Harvester', 'OSE_statewide'))
    ap.add_argument('--out', default=os.path.join(here, '..', 'data', 'water-systems.js'))
    ap.add_argument('--max-pop', type=int, default=None, help='leave out systems serving more people (default: keep all)')
    ap.add_argument('--force', action='store_true', help='write the data file even when a source failed or counts dropped')
    a = ap.parse_args()
    problems = []

    print('NMED community water system sources…')
    # layers: 1 active groundwater sources, 0 active surface-water sources (inactive sources, layer 2, are left out)
    feats = []
    for lyr in (1, 0):
        try:
            feats += [dict(f['attributes'], _layer=lyr) for f in query_all(f'{NMED}/{lyr}/query', '1=1', '*')]
        except Exception as e:
            print('  layer', lyr, 'failed:', e, file=sys.stderr); problems.append(f'NMED source layer {lyr}: {e}')
    feats = [f for f in feats if (a.max_pop is None or (f.get('D_POPULATION_COUNT') or 0) <= a.max_pop) and f.get('LAT') and f.get('LON')]
    systems = {}
    for f in feats:
        sid = f['NUMBER0']
        s = systems.setdefault(sid, {'id': sid, 'name': (f.get('SYSTEM_NAME') or '').strip(), 'county': (f.get('D_PRIN_CNTY_SVD_NM') or '').title(),
                                     'city': (f.get('D_PRIN_CITY_SVD_NM') or '').title(), 'pop': int(f.get('D_POPULATION_COUNT') or 0),
                                     'store_gal': num(f.get('D_TTL_STOR_CAP_MSR')), 'prim': f.get('D_FED_PRIM_SRC_CD') or '', 'type': f.get('D_PWS_FED_TYPE_CD') or '',
                                     'office': (f.get('OFFICE') or '').title(), 'wells': []})
        s['wells'].append({'name': (f.get('FACILITY_NAME') or '').strip(), 'local': (f.get('TINWSF_LOCAL_NAME') or '').strip(), 'fid': f.get('ST_ASGN_IDENT_CD') or '', 'type': f.get('FACILITY_TYPE') or '',
                           'water': f.get('WATER_TYPE_CODE') or '', 'avail': f.get('AVAILABILITY_CODE') or '',
                           'lat': round(f['LAT'], 6), 'lon': round(f['LON'], 6), 'depth': num(f.get('DEPTH_OF_WELL')),
                           'swl': num(f.get('STATIC_WATER_LEVEL')), 'swl_date': datetime.datetime.fromtimestamp(f["DATA_COLLECTION_DT"] / 1000, datetime.timezone.utc).date().isoformat() if f.get('DATA_COLLECTION_DT') else ''})
    for s in systems.values():
        s['mdw'] = bool(MDW_RE.search(s['name']))
        # EPA size classes by population served
        p = s['pop']; s['size'] = 'very small' if p <= 500 else 'small' if p <= 3300 else 'medium' if p <= 10000 else 'large' if p <= 100000 else 'very large'
    print(f'  {len(systems)} systems ({sum(s["mdw"] for s in systems.values())} mutual domestic), {sum(len(s["wells"]) for s in systems.values())} sources')

    # ---- OSE W2W well PODs within CAND_M of every source
    print('OSE W2W well records near each source…')
    allw = [(s, w) for s in systems.values() for w in s['wells']]
    pods = {}
    for i in range(0, len(allw), 50):
        batch = allw[i:i + 50]
        body = {'geometry': json.dumps({'points': [[w['lon'], w['lat']] for _, w in batch], 'spatialReference': {'wkid': 4326}}),
                'geometryType': 'esriGeometryMultipoint', 'inSR': 4326, 'distance': CAND_M, 'units': 'esriSRUnit_Meter',
                'spatialRel': 'esriSpatialRelIntersects', 'outFields': 'POD,Use,WellDepth_ft,PERF_Top_fbgs,PERF_Bot_fbgs,PERF,DTW_Initial_ft,SWL,FinishYear,PODStatus,Metered,PLSS_Located,Owners,Total_POD_Div_AFY,EstimatedYield_GPM,Scanned_WellLog_Link',
                'returnGeometry': 'true', 'outSR': 4326, 'orderByFields': 'OBJECTID', 'f': 'json'}
        off = 0
        while True:
            body['resultOffset'] = off; j = get_json(W2W, data=body); fs = j.get('features', [])
            for f in fs:
                at, g = f['attributes'], f.get('geometry') or {}
                if at.get('POD') and g.get('x') is not None:
                    pods[at['POD']] = dict(at, lon=g['x'], lat=g['y'])
            if not j.get('exceededTransferLimit') or not fs: break
            off += len(fs)
        print(f'  {min(i + 50, len(allw))}/{len(allw)} sources, {len(pods)} records', end='\r')
    print()

    # ---- harvester: screens (pumping and its meter screening are added by pumping_qc below)
    perf = {}
    fp = os.path.join(a.harvest, 'perforations.csv')
    if os.path.exists(fp):
        with open(fp, newline='', encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                if r['pod_file'] in pods and num(r['top_ft']) is not None:
                    perf.setdefault(r['pod_file'], []).append([num(r['top_ft']), num(r['bottom_ft'])])

    # ---- NMBGMR network wells by OSE well ID
    cw = {}
    try:
        for f in query_all(CWLN, '1=1', 'PointID,OSEWellID'):
            k = str(f['attributes'].get('OSEWellID') or '').strip().upper()
            if k and k not in ('X', 'NONE', 'NA'): cw.setdefault(k, []).append(f['attributes']['PointID'])
    except Exception as e:
        print('  NMBGMR network failed:', e, file=sys.stderr); problems.append(f'NMBGMR network OSE IDs: {e}')

    def pod_out(p, d, how):
        pid = p['POD']; sc = perf.get(pid)
        top = num(p.get('PERF_Top_fbgs')); bot = num(p.get('PERF_Bot_fbgs'))
        if sc:
            sc = sorted(sc); top = top if top else sc[0][0]; bot = bot if bot else max(x[1] or 0 for x in sc) or None
        o = {'pod': pid, 'm': round(d, 1), 'how': how, 'use': p.get('Use') or '', 'owner': (p.get('Owners') or '').strip(),
             'depth': num(p.get('WellDepth_ft')), 'ptop': top if top and top > 0 else None, 'pbot': bot if bot and bot > 0 else None,
             'dtw0': num(p.get('DTW_Initial_ft')), 'swl': num(p.get('SWL')), 'year': p.get('FinishYear'), 'status': p.get('PODStatus') or '',
             'plss': p.get('PLSS_Located') == 1, 'metered': p.get('Metered') == 1, 'yield_gpm': num(p.get('EstimatedYield_GPM')),
             'log': p.get('Scanned_WellLog_Link') or ''}
        if sc: o['screens'] = sc
        if pid.upper() in cw: o['nmbgmr'] = cw[pid.upper()]
        return {k: v for k, v in o.items() if v not in (None, '', [], False) or k in ('m', 'how')}

    # ---- match
    plist = list(pods.values()); n_match = {'5 m': 0, 'owner and depth': 0}
    for s in systems.values():
        toks = tokens(s['name'])
        used = set()
        for w in s['wells']:
            near = sorted(((metres(w['lat'], w['lon'], p['lat'], p['lon']), p) for p in plist
                           if abs(p['lat'] - w['lat']) < 0.003 and abs(p['lon'] - w['lon']) < 0.004), key=lambda t: t[0])
            near = [(d, p) for d, p in near if d <= CAND_M]
            best, how = None, None
            close = [(d, p) for d, p in near if d <= MATCH_M]
            if close:   # several records at one spot (replacement wells): the one whose depth agrees, else the nearest
                agree = [(d, p) for d, p in close if depth_agrees(w['depth'], num(p.get('WellDepth_ft')))]
                best, how = (agree or close)[0], '5 m'
            else:
                ok = [(d, p) for d, p in near if d <= CONFIRM_M and toks & tokens(p.get('Owners'), set())
                      and depth_agrees(w['depth'], num(p.get('WellDepth_ft'))) and p['POD'] not in used]
                if ok: best, how = ok[0], 'owner and depth'
            if best:
                w['ose'] = pod_out(best[1], best[0], how); used.add(best[1]['POD']); n_match[how] += 1
            cands = []
            for d, p in near:
                if best and p['POD'] == best[1]['POD']: continue
                c = pod_out(p, d, 'candidate')
                c['owner_match'] = bool(toks & tokens(p.get('Owners'), set()))
                c['depth_match'] = depth_agrees(w['depth'], num(p.get('WellDepth_ft')))
                cands.append(c)
            # most plausible first: owner and depth, then either, then distance
            cands.sort(key=lambda c: (-(c['owner_match'] + c['depth_match']), c['m']))
            if cands: w['cand'] = cands

    # ---- pumping belongs to the system OSE records it under, not to one POD per supply well
    # OSE meters points of diversion, not NMED's supply wells, and a system usually has more PODs than NMED lists wells: a
    # replacement well beside the old one, a second POD on one right, a well NMED never listed. Matching one POD per supply well
    # leaves the rest counted for nobody. A POD is this system's when OSE's own owner field names it. Where two systems' names
    # fit one owner string equally well, neither takes it - it is recorded as a tie for review, because guessing would move one
    # real system's water to another. js/app.js applies the same rule at run time and prefers s['pods'] when it is here.
    def assign_pods_by_owner(S):
        pods = {}
        for s in S:
            st = tokens(s['name'])
            for w in s['wells']:
                for o, conf in [(w.get('ose'), True)] + [(c, False) for c in w.get('cand') or []]:
                    if not o: continue
                    e = pods.setdefault(o['pod'], {'o': o, 'claims': []})
                    if len(o.get('pump') or []) > len(e['o'].get('pump') or []): e['o'] = o
                    e['claims'].append((s, len(st & tokens(o.get('owner'))), conf))
        extra, ties = 0, []
        for pid, e in sorted(pods.items()):
            if not (e['o'].get('pump')): continue          # no meter record: nothing to count
            if any(c[2] for c in e['claims']): continue    # already counted through a supply well
            own = [c for c in e['claims'] if c[1] > 0]
            if not own: continue                           # OSE's owner does not name any system here
            top = max(c[1] for c in own)
            best = [c for c in own if c[1] == top]
            ids = sorted({c[0]['id'] for c in best})
            if len(ids) > 1:
                ties.append({'pod': pid, 'owner': e['o'].get('owner') or '', 'systems': ids})
                continue
            o = dict(e['o']); o['how'] = 'owner'
            best[0][0].setdefault('pods', []).append(o); extra += 1
        return extra, ties
    extra_pods, pod_ties = assign_pods_by_owner(list(systems.values()))
    print(f'  {extra_pods} metered OSE records counted from the owner name; {len(pod_ties)} left as ties for review')

    # ---- water-level wells (Weaver): the system's own (within OWN_M of a source, or the NMBGMR network well with the source's
    # OSE well ID) and nearby wells within NEAR_MI miles
    print('Water-level wells (NM Unified Water Data API)…')
    def weaver_all(coll, props):
        out, off = [], 0
        while True:
            j = get_json(f'{WEAVER}/{coll}/items', {'f': 'json', 'limit': 10000, 'offset': off, 'properties': props})
            fs = j.get('features', []); out += fs
            if len(fs) < 10000: return out
            off += len(fs)
    wls = weaver_all('nm_waterlevels_summary', 'source,id,name,well_depth,nrecords,earliest_date,latest_date')
    trends = {}
    try:
        for f in weaver_all('nm_waterlevel_trends', 'source,id,slope_per_year,trend_category,mk_p_value,first_observation_datetime,last_observation_datetime'):
            p = f['properties']; trends[(p['source'], str(p['id']))] = p
    except Exception as e:
        print('  trends failed:', e, file=sys.stderr); problems.append(f'water-level trends: {e}')
    # ---- NMBGMR's own wells (Ocotillo), which Weaver has not taken in yet
    # Weaver is the integrated API; Ocotillo is NMBGMR's own database, one of the things Weaver integrates, and it runs ahead.
    # A well the Bureau holds that Weaver has not ingested is missing from Weaver's summary entirely, so it is added here in the
    # same shape and everything downstream - the twin merge, the grid, own/near, the keep list - treats it like any other well.
    # Two things about this API, both of which look like faults if you don't know them:
    #   manual_waterlevels is an OGC API - EDR collection, so it answers /locations, NOT /items (/items returns 400
    #   "Invalid provider type"); and that locations list ignores limit and offset and returns all of them at once. Every other
    #   Ocotillo collection is an ordinary feature collection whose limit is 1000 - over it, 400 "Limit of 1000 exceeded".
    print("NMBGMR's own wells (Ocotillo)…")
    OCO = 'https://ocotillo-api.newmexicowaterdata.org/ogcapi/collections'
    def oco_paged(coll):
        out, off = [], 0
        while True:
            j = get_json(f'{OCO}/{coll}/items', {'f': 'json', 'limit': 1000, 'offset': off})
            fs = j.get('features', []); out += fs
            if len(fs) < 1000: return out
            off += len(fs)
    try:
        locs = get_json(f'{OCO}/manual_waterlevels/locations', {'f': 'json'}).get('features', [])
        chartable = {str((f.get('properties') or {}).get('name') or '').strip().upper() for f in locs}
        chartable.discard('')
        oco_sum = oco_paged('water_well_summary')
        oco_tr = {f.get('id'): (f.get('properties') or {}) for f in oco_paged('depth_to_water_trend_wells')}
        have = {str(p['id']).strip().upper() for f in wls for p in [f['properties']] if p.get('source') == 'NMBGMR'}
        added, skipped_nochart = 0, 0
        for f in oco_sum:
            q, g = f.get('properties') or {}, f.get('geometry') or {}
            nm = str(q.get('name') or '').strip()
            if not nm or nm.upper() in have: continue
            if nm.upper() not in chartable:
                # water_well_summary holds more wells than manual_waterlevels has locations; those extra ones would carry a
                # reading count and then chart nothing, because the count is of a level that is not a manual one.
                skipped_nochart += 1; continue
            if g.get('type') != 'Point': continue
            t = oco_tr.get(f.get('id')) or {}
            n = int(q.get('total_water_levels') or t.get('record_count') or 0)
            if not n: continue
            wls.append({'properties': {'source': 'NMBGMR/Ocotillo', 'id': nm, 'name': nm,
                                       'well_depth': num(q.get('well_depth')), 'nrecords': n,
                                       'earliest_date': str(t.get('first_observation_datetime') or '')[:10],
                                       'latest_date': str(t.get('last_observation_datetime') or q.get('last_water_level_datetime') or '')[:10]},
                        'geometry': g})
            sl = t.get('slope_ft_per_year', q.get('water_level_trend_ft_per_year'))
            trends[('NMBGMR/Ocotillo', nm)] = {'slope_per_year': None if sl is None else float(sl),
                                               'trend_category': t.get('trend_category') or '', 'mk_p_value': None}
            have.add(nm.upper()); added += 1
        print(f'  {added} wells NMBGMR has that Weaver has not; {skipped_nochart} left out because their readings cannot be fetched')
    except Exception as e:
        print('  Ocotillo wells failed:', e, file=sys.stderr); problems.append(f"NMBGMR's own wells (Ocotillo): {e}")

    WL, wl_idx, grid = [], {}, {}
    for f in wls:
        p, g = f['properties'], f.get('geometry') or {}
        if g.get('type') != 'Point' or not p.get('nrecords'): continue
        lon, lat = g['coordinates'][:2]
        k = (p['source'], str(p['id']))
        if k in wl_idx: continue
        t = trends.get(k) or {}
        row = [p['source'], str(p['id']), p.get('name') or str(p['id']), round(lat, 6), round(lon, 6), num(p.get('well_depth')), p.get('nrecords') or 0,
               (p.get('earliest_date') or '')[:10], (p.get('latest_date') or '')[:10],
               None if t.get('slope_per_year') is None else round(t['slope_per_year'], 3), t.get('trend_category') or '', None if t.get('mk_p_value') is None else round(t['mk_p_value'], 4)]
        wl_idx[k] = len(WL); WL.append(row)
        grid.setdefault((int(lat * 20), int(lon * 20)), []).append(wl_idx[k])
    WL, wl_idx = merge_twins(WL)   # one well recorded under more than one source becomes one well
    grid = {}
    for i, r in enumerate(WL): grid.setdefault((int(r[3] * 20), int(r[4] * 20)), []).append(i)
    by_nm_name = {nm.upper(): i for i, r in enumerate(WL) for src, _, nm, *_ in [r[:3]] + (r[12] if len(r) > 12 else []) if src == 'NMBGMR'}
    def wl_near(lat, lon, m):
        cy, cx, out = int(lat * 20), int(lon * 20), []
        r = int(m / 5000) + 1
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r, cx + r + 1):
                for i in grid.get((y, x), []):
                    d = metres(lat, lon, WL[i][3], WL[i][4])
                    if d <= m: out.append((d, i))
        return out
    used_wl = set()
    for s in systems.values():
        own, near = {}, {}
        for wi, w in enumerate(s['wells']):
            for d, i in wl_near(w['lat'], w['lon'], NEAR_MI * 1609.344):
                if d <= OWN_M:
                    if i not in own or d < own[i][1]: own[i] = [i, round(d, 1), f'within {OWN_M} m', wi]
                elif i not in near or d < near[i][1]: near[i] = [i, round(d)]
            o = w.get('ose')
            for pid in (o or {}).get('nmbgmr', []):
                i = by_nm_name.get(str(pid).upper())
                if i is not None and i not in own:
                    own[i] = [i, round(metres(w['lat'], w['lon'], WL[i][3], WL[i][4]), 1), 'OSE well ID ' + o['pod'], wi]
        for i in own: near.pop(i, None)
        s['own'] = sorted(own.values(), key=lambda r: WL[r[0]][8], reverse=True)
        s['near'] = sorted(near.values(), key=lambda r: r[1])
        used_wl.update(r[0] for r in s['own']); used_wl.update(r[0] for r in s['near'])
    # keep only the wells the systems refer to, renumbered
    keep = sorted(used_wl); remap = {o: n for n, o in enumerate(keep)}
    for s in systems.values():
        for r in s['own'] + s['near']: r[0] = remap[r[0]]
    WL = [WL[i] for i in keep]
    print(f'  {len(wls)} wells in the API, {len(WL)} at or within {NEAR_MI} mi of a system')

    # ---- service areas
    print('OSE service-area outlines…')
    try:
        for f in query_all(OSE_PWS, '1=1', 'Water_System_ID,PublicSystemName,Sys_Type,Polygon_Basis', geom=True, page=200):
            sid = (f['attributes'].get('Water_System_ID') or '').strip()
            if sid in systems and f.get('geometry'):
                rings = [simplify([[round(x, 5), round(y, 5)] for x, y in r], 0.00015) for r in f['geometry']['rings']]
                systems[sid]['area'] = [r for r in rings if len(r) >= 4]
                systems[sid]['area_basis'] = f['attributes'].get('Polygon_Basis') or ''
    except Exception as e:
        print('  service areas failed:', e, file=sys.stderr); problems.append(f'service areas: {e}')

    out = {'gen': datetime.date.today().isoformat(),
           'wl_cols': ['source', 'id', 'name', 'lat', 'lon', 'well_depth_ft', 'readings', 'first', 'last', 'trend_ft_per_yr', 'trend_category', 'mk_p'], 'wl': WL,
           'rules': {'match_m': MATCH_M, 'confirm_m': CONFIRM_M, 'cand_m': CAND_M, 'depth': 'within 5 ft or 5 %', 'max_pop': a.max_pop, 'scope_pop': 3300, 'own_m': OWN_M, 'near_mi': NEAR_MI},
           'systems': sorted(systems.values(), key=lambda s: s['name'])}
    # metered pumping with the harvester's meter screening, and each system's county and HUC-10
    sys.path.insert(0, here); import pumping_qc, build_areas
    pumping_qc.apply(out, a.harvest)
    try:
        build_areas.apply(out)
    except Exception as e:
        print('  counties / HUC-10s failed:', e, file=sys.stderr); problems.append(f'counties and HUC-10s: {e}')
    # depths of water-level wells the water-level summary leaves blank, from five other sources (a failed source is skipped, not fatal)
    import fill_wl_depths
    try:
        fill_wl_depths.apply(out)
    except Exception as e:
        print('  well depths could not be filled:', e, '- run python tools/fill_wl_depths.py later', file=sys.stderr)
    # geologic units (aquifers) of water-level and supply wells, from NMBGMR and USGS records
    import fill_geology
    try:
        fill_geology.apply(out)
    except Exception as e:
        print('  geologic units could not be added:', e, '- run python tools/fill_geology.py later', file=sys.stderr)
    nw = sum(len(s['wells']) for s in systems.values())
    # stop rather than publish a damaged file: a failed source, or counts far below the last build's
    new = counts(out)
    old = previous_counts(a.out)
    for k, v in new.items():
        if old.get(k) and v < old[k] * (1 - DROP_LIMIT):
            problems.append(f'{k}: {v} against {old[k]} in the last build')
    if problems and not a.force:
        print('\nNOT WRITTEN - the data file was left as it was:\n  ' + '\n  '.join(problems) + '\nRun again later, or with --force to write it anyway.', file=sys.stderr)
        sys.exit(1)
    js = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
    with open(a.out, 'w', encoding='utf-8') as fh:
        fh.write('/* generated by tools/build_water_systems.py - do not edit */\n(window.SWS_DATA = window.SWS_DATA || {})["systems"] = ' + js + ';\n')
    stamp_index(os.path.join(here, '..'), 'water-systems.js')
    print('counts:', ', '.join(f'{k} {v}' for k, v in new.items()))
    mb = os.path.getsize(a.out) / 1e6
    if mb > MAX_MB:
        print(f'WARNING: {a.out} is {mb:.1f} MB, over the {MAX_MB} MB limit. Use --max-pop to leave out larger systems, or lower NEAR_MI.', file=sys.stderr)
    print(f'wrote {a.out}: {len(systems)} systems, {nw} sources; matched {n_match["5 m"]} within {MATCH_M} m and {n_match["owner and depth"]} by owner and depth; '
          f'{sum(1 for s in systems.values() for w in s["wells"] if w.get("ose", {}).get("pump"))} with metered pumping; {len(js) / 1e6:.2f} MB')
    # the yearly water levels for the Summary tab are tied to this file's list of wells, so they are rebuilt with it
    import build_levels
    try:
        build_levels.run(os.path.join(here, '..'))
    except Exception as e:
        print('  yearly water levels failed:', e, '- run python tools/build_levels.py later; until then the Summary tab has no water levels', file=sys.stderr)
        return
    # then records of one well whose depth was unknown at the first merge: by filled depth, agreeing water levels or the same name
    import merge_wells
    try:
        merge_wells.run(os.path.join(here, '..'))
    except Exception as e:
        print('  merging wells by water levels failed:', e, '- run python tools/merge_wells.py later', file=sys.stderr)
    # then wells NMBGMR lists under a system's PWS ID, near one of its supply wells, are that supply well
    import link_pws_ids
    try:
        link_pws_ids.run(os.path.join(here, '..'))
    except Exception as e:
        print('  matching wells by PWS ID failed:', e, '- run python tools/link_pws_ids.py later', file=sys.stderr)
    # then every ID the sources share: NMBGMR's OSE well IDs both ways, OSE numbers in NMED's names, the Meter Harvester's crosswalk
    import cross_ids
    try:
        cross_ids.run_all(os.path.join(here, '..'))
    except Exception as e:
        print('  cross-referencing IDs failed:', e, '- run python tools/cross_ids.py later', file=sys.stderr)
    # then the datasets from the Public Water Data Catalog that bear on each system (water rights, aquifer tests, inactive sources,
    # wildfires, colonias, social vulnerability, basins and regulations, funding projects)
    import catalog_context
    try:
        catalog_context.run(os.path.join(here, '..'))
    except Exception as e:
        print('  adding the catalog datasets failed:', e, '- run python tools/catalog_context.py later', file=sys.stderr)


def counts(D):
    S = D['systems']
    return {'systems': len(S), 'supply wells': sum(len(s['wells']) for s in S),
            'matched OSE records': sum(1 for s in S for w in s['wells'] if w.get('ose')),
            'OSE records counted from the owner name': sum(len(s.get('pods') or []) for s in S),
            'records with metered pumping': sum(1 for s in S for w in s['wells'] if (w.get('ose') or {}).get('pump')),
            'water-level wells': len(D['wl']), 'service areas': sum(1 for s in S if s.get('area')),
            'systems placed in a HUC-10': sum(1 for s in S if s.get('huc10'))}


def previous_counts(path):
    try:
        body = open(path, encoding='utf-8').read().split('["systems"] = ', 1)[1]
        return counts(json.loads(body.rstrip().rstrip(';')))
    except Exception:
        return {}


TWIN_M = 10          # water-level records this close (m) and of the same depth are one well recorded under more than one source
TWIN_DEPTH = 0.10    # same depth: both depths recorded and within this share of each other


def merge_twins(WL):
    """One physical well is often recorded under two or three sources (telemetry and manual, NMBGMR and USGS). Records within TWIN_M
    of each other whose recorded depths agree (within TWIN_DEPTH) become one well, so it is counted once and charted with all its
    readings. The merged row keeps the place, name and depth of the record with the most readings; its reading count, first and last
    dates cover all of them; row[12] lists the other records as [source, id, name, readings]. Returns (rows, {(source, id): index})
    with every record's key pointing at its well. Records of unknown depth are never merged."""
    parent = list(range(len(WL)))
    def find(i):
        while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
        return i
    grid = {}
    for i, r in enumerate(WL): grid.setdefault((int(r[3] * 2000), int(r[4] * 2000)), []).append(i)
    for i, A in enumerate(WL):
        if not A[5]: continue
        a, b = int(A[3] * 2000), int(A[4] * 2000)
        for x in (a - 1, a, a + 1):
            for y in (b - 1, b, b + 1):
                for j in grid.get((x, y), ()):
                    B = WL[j]
                    if j > i and B[5] and metres(A[3], A[4], B[3], B[4]) <= TWIN_M and abs(A[5] - B[5]) <= TWIN_DEPTH * max(A[5], B[5]):
                        parent[find(j)] = find(i)
    groups = {}
    for i in range(len(WL)): groups.setdefault(find(i), []).append(i)
    out, key, done = [], {}, set()
    for i in range(len(WL)):
        g = groups[find(i)]
        if g[0] in done: continue
        done.add(g[0])
        rep = max(g, key=lambda j: (WL[j][6] or 0, -j))
        row = list(WL[rep])
        if len(g) > 1:
            row[6] = sum(WL[j][6] or 0 for j in g)
            row[7] = min((WL[j][7] for j in g if WL[j][7]), default='')
            row[8] = max((WL[j][8] for j in g if WL[j][8]), default='')
            if row[9] is None:
                t = max((j for j in g if WL[j][9] is not None), key=lambda j: WL[j][6] or 0, default=None)
                if t is not None: row[9:12] = WL[t][9:12]
            row.append([[WL[j][0], WL[j][1], WL[j][2], WL[j][6] or 0] for j in g if j != rep])
        for j in g: key[(WL[j][0], str(WL[j][1]))] = len(out)
        out.append(row)
    return out, key


def stamp_index(root, fname):
    """Give the data file a new ?v= in index.html, so browsers and GitHub Pages fetch the rebuilt file, not a cached one."""
    import datetime, re
    idx = os.path.join(root, 'index.html')
    if not os.path.exists(idx): return
    html = open(idx, encoding='utf-8').read()
    v = datetime.datetime.now().strftime('%Y%m%d%H%M')
    new = re.sub(r'data/' + re.escape(fname) + r'(\?v=[^"]*)?"', 'data/' + fname + '?v=' + v + '"', html)
    if new != html:
        with open(idx, 'w', encoding='utf-8', newline='') as fh: fh.write(new)

if __name__ == '__main__':
    main()
