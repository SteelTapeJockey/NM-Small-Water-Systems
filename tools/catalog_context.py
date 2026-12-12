"""Adds to data/water-systems.js the datasets from the Public Water Data Catalog that bear on each system, joined by ID where the
sources share one and by place where they don't. Run by build_water_systems.py after cross_ids.py, or alone (any time):

    python tools/catalog_context.py

What it adds, and how each is joined:

- OSE water rights (All OSE Water Right Records): every water right on each supply well's OSE record and on each candidate record,
  by the record's POD record number (Waters-to-Wells RecNo = the table's pod_rec_nbr). The page counts a right shared by several
  wells once per system.
- OSE aquifer tests: tests on a supply well's OSE record (by OSE number).
- NMED inactive drinking water sources: each system's wells and springs NMED lists as inactive (by PWS ID). Their OSE numbers and
  places are kept so the ID cross-reference can use them.
- OSE Regional Water System Areas: water planning region, OSE status and type, NMED Drinking Water Watch link (by PWS ID).
- RCAC regionalization alliances and the Hermits Peak-Calf Canyon water systems (by PWS ID).
- Wildfire perimeters since 2000 (NIFC: the catalog's NMED copy for 2019 on, NIFC's Interagency Fire Perimeter History before):
  supply wells, springs and intakes inside a burned area.
- Colonias (HUD, via NMED): a colonia polygon that contains a supply well or overlaps the service area.
- CDC Social Vulnerability Index (NM DHSEM): the census tract at the system.
- OSE declared groundwater basins and water-right regulations (critical management areas, well limits and the like) at the
  supply wells.
- NMED Construction Programs Bureau projects and NMED/OGC water infrastructure (ICIP) requests: matched by name and county only
  when the names agree once words like "Village of" or "MDWCA" are dropped, a county name matches only a county system, and the
  county is the same. The page says so.

Nothing is guessed: a system without a match gets nothing for that dataset.
"""
import argparse, json, math, os, re, sys, time, urllib.parse, urllib.request

try:
    from shapely.geometry import Point, shape
    from shapely.strtree import STRtree
except ImportError:
    sys.exit('needs shapely: pip install shapely')

OSE = 'https://services2.arcgis.com/qXZbWTdPDbTjl7Dy/arcgis/rest/services/'
W2W = 'https://gis.ose.nm.gov/server_s/rest/services/PODS/W2W_Well_PODs/MapServer/0'
WR = OSE + 'All_OSE_WaterRight_Records/FeatureServer/0'
TESTS = OSE + 'OSE_Aquifer_Test_Wells_view_pub/FeatureServer/0'
REGIONAL = OSE + 'New_Mexico_Regional_Water_System_Areas/FeatureServer/0'
HPCC = OSE + 'Hermits_Peak_Calf_Canyon_Water_Systems/FeatureServer/7'
BASINS = OSE + 'DeclaredGroundwaterBasins/FeatureServer/0'
REGS = OSE + 'WaterRight_Regulations/FeatureServer/0'
NMED = 'https://mercator.env.nm.gov/server/rest/services/'
INACTIVE = NMED + 'dwb/drinking_water_sources/FeatureServer/2'
FIRES = NMED + 'nifc/historic_wildfires/MapServer/'
NIFC_HIST = 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0'
COLONIAS = NMED + 'hud/colonias/MapServer/0'
CPB = NMED + 'cpb/cpb_projects/FeatureServer/0'
WIT = NMED + 'ogc/wit/MapServer/'          # 2 water and wastewater, 4 water
SVI = 'https://services1.arcgis.com/yuDfGMaoVTcDkkTj/arcgis/rest/services/New_Mexico_Social_Vulnerability__WebMap__WFL1/FeatureServer/0'
RCAC = 'https://services7.arcgis.com/VvDhjy22O6ebUca0/ArcGIS/rest/services/NM_Regionalization/FeatureServer'
NM_BOX = '-109.1,31.3,-103,37.1'
VALID_WR = {'PMT', 'LIC', 'DCL', 'ADJ'}     # permit, license, declaration, adjudicated: the statuses summed as permitted diversion


def get(url, data=None, tries=4, timeout=120):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data else None, headers={'User-Agent': 'sws-build'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                j = json.loads(r.read().decode('utf-8', 'replace'))
            if isinstance(j, dict) and j.get('error'): raise RuntimeError(str(j['error']))
            return j
        except Exception as e:
            if k == tries - 1: raise RuntimeError(f'{url.split("?")[0]}: {e}')
            time.sleep(3 * (k + 1))


def rows(layer, where='1=1', fields='*', geom=False, box=False, page=1000):
    """Every feature of a layer, paged (POST, so long WHERE clauses work)."""
    out, off = [], 0
    while True:
        p = {'where': where, 'outFields': fields, 'returnGeometry': 'true' if geom else 'false', 'outSR': '4326', 'f': 'geojson' if geom else 'json',
             'resultOffset': off, 'resultRecordCount': page}
        if box: p.update(geometry=NM_BOX, geometryType='esriGeometryEnvelope', inSR='4326', spatialRel='esriSpatialRelIntersects')
        j = get(layer + '/query', p)
        fs = j.get('features', [])
        out += [f if geom else f['attributes'] for f in fs]
        if len(fs) < page and not j.get('exceededTransferLimit') and not (j.get('properties') or {}).get('exceededTransferLimit'): break
        off += len(fs)
    return out


def read_js(path, key):
    return json.loads(open(path, encoding='utf-8').read().split(f'["{key}"] = ', 1)[1].rstrip().rstrip(';'))


def write_js(path, key, obj, by):
    js = json.dumps(obj, separators=(',', ':'), ensure_ascii=False)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(f'/* generated by tools/{by} - do not edit */\n(window.SWS_DATA = window.SWS_DATA || {{}})["{key}"] = ' + js + ';\n')


def key(pod):
    """OSE number compared with separators in the suffix ignored (OSE writes both H-00685-S2 and LRG-06356-S-2)."""
    m = re.match(r'\s*([A-Z]+)\s*-?\s*0*(\d+)\s*(.*)$', str(pod or '').upper())
    return (m.group(1), int(m.group(2)), re.sub(r'[^A-Z0-9]', '', m.group(3))) if m else None


def num(v):
    try:
        x = float(str(v).replace(',', '')); return x if math.isfinite(x) else None
    except (TypeError, ValueError): return None


def ymd(ms):
    return time.strftime('%Y-%m-%d', time.gmtime(ms / 1000)) if isinstance(ms, (int, float)) else None


DROP = r'\b(CITY|TOWN|VILLAGE|COUNTY|OF|THE|MDWCA|MDWUA|MDWA|MDWC|MDW|MUTUAL|DOMESTIC|WATER|WATERS|CONSUMERS?|ASSOCIATION|ASSOC|ASSN|WUA|USERS?|' \
       r'SYSTEMS?|W&SD|WSD|SANITATION|SANITARY|DISTRICT|DIST|COMMUNITY|INC|COOP|CO-OP|COOPERATIVE|AUTHORITY|UTILITY|UTILITIES|AND|SEWER|WASTEWATER|' \
       r'IMPROVEMENTS?|PUBLIC|WORKS|CORPORATION|CORP|LLC|NM|NEW MEXICO)\b'


def kind(name):
    return 'county' if re.search(r'\bCOUNTY\b', str(name or '').upper()) else 'other'


def core(name):
    s = re.sub(r'\(.*?\)', ' ', str(name or '').upper()).replace('&', ' & ')
    s = re.sub(r'[^A-Z& ]', ' ', s.replace("'", ''))
    s = re.sub(DROP, ' ', s)
    return ' '.join(s.split())


def run(root, log=print):
    path = os.path.join(root, 'data', 'water-systems.js')
    D = read_js(path, 'systems')
    S = D['systems']
    by_id = {s['id']: s for s in S}
    stat = {}

    # ---- OSE water rights, by POD record number: on every matched record and every candidate, so a record accepted on the page
    #      brings its rights too. Rights are stored once (D['wr'], by OSE's water-right summary number) and records list theirs. ----
    recs_of = [o for s in S for w in s['wells'] for o in ([w['ose']] if w.get('ose') else []) + w.get('cand', [])]
    pods = sorted({o['pod'] for o in recs_of})
    rec = {}
    for i in range(0, len(pods), 80):
        chunk = pods[i:i + 80]
        for a in rows(W2W, "POD IN (" + ','.join("'" + p.replace("'", "''") + "'" for p in chunk) + ")", 'POD,RecNo'):
            if a.get('RecNo'): rec[a['POD']] = a['RecNo']
    recs = sorted(set(rec.values()))
    by_rec, wr = {}, {}
    for i in range(0, len(recs), 150):
        for a in rows(WR, f"pod_rec_nbr IN ({','.join(map(str, recs[i:i + 150]))})", 'sum_rec_nbr,pod_rec_nbr,db_file,status,use_,total_div,nmwrrs_wrsum_url'):
            by_rec.setdefault(a['pod_rec_nbr'], set()).add(a['sum_rec_nbr'])
            # the NMWRRS summary link is rebuilt on the page from the file number (it always matches the table's link)
            wr[str(a['sum_rec_nbr'])] = [a['db_file'], a['status'] or '', a['use_'] or '', num(a['total_div'])]
    for o in recs_of:
        o.pop('wr', None); o.pop('rec', None)
        r = rec.get(o['pod'])
        if r: o['rec'] = r
        if by_rec.get(r): o['wr'] = sorted(by_rec[r])
    for s in S: s.pop('wr', None)
    D['wr'] = wr
    D['wr_cols'] = ['file', 'status', 'use', 'af_per_yr']
    n_wr = sum(1 for s in S if any(w.get('ose', {}).get('wr') for w in s['wells']))
    stat['water rights'] = f'{len(rec)} of {len(pods)} OSE records (matched and candidates) found in Waters-to-Wells; {len(wr)} water rights; {n_wr} systems have rights on their matched records'

    # ---- OSE aquifer tests, by OSE number ----
    tests = {}
    for a in rows(TESTS):
        k = key(a.get('OSE_POD_ID'))
        if not k: continue
        tests.setdefault(k, []).append([ymd(a.get('TEST_DATE_DT')) or a.get('TEST_DATE'), a.get('TEST_TYPE') or '', num(a.get('PUMPING_RATE_GPM')),
                                        num(a.get('TEST_DURATION_MINUTES')), num(a.get('TRANS_DRAWDOWN_LOW_FT2PD')) or num(a.get('TRANS_RECOVERY_LOW_FT2PD')),
                                        num(a.get('SPECIFIC_CAPACITY_LOW_GPM_P_FT')), num(a.get('START_WATER_LEVEL_FT_BMP')), (a.get('FORMATION_NAME') or '').strip(),
                                        (a.get('REFERENCE') or '').strip()[:300]])
    n_t = 0
    for s in S:
        for w in s['wells']:
            w.pop('tests', None)
            o = w.get('ose')
            t = tests.get(key(o['pod'])) if o else None
            if t: w['tests'] = sorted(t, key=lambda x: x[0] or ''); n_t += 1
    stat['aquifer tests'] = f'{n_t} supply wells have OSE aquifer tests ({sum(len(v) for v in tests.values())} tests statewide)'

    # ---- NMED inactive sources, by PWS ID ----
    n_in = 0
    for s in S: s.pop('inactive', None)
    for a in rows(INACTIVE):
        s = by_id.get(a.get('NUMBER0'))
        if not s: continue
        nm = (a.get('FACILITY_NAME') or '').strip(); loc = (a.get('TINWSF_LOCAL_NAME') or '').strip()
        s.setdefault('inactive', []).append({k: v for k, v in {'name': nm, 'local': loc, 'fid': a.get('ST_ASGN_IDENT_CD') or '', 'type': a.get('FACILITY_TYPE') or '',
            'water': a.get('WATER_TYPE_CODE') or '', 'depth': num(a.get('DEPTH_OF_WELL')), 'lat': num(a.get('LAT')), 'lon': num(a.get('LON')),
            'date': ymd(a.get('DATA_COLLECTION_DT'))}.items() if v not in (None, '')})
        n_in += 1
    # cross-referenced like the active ones: water-level wells at the same spot (the own-well distance) and OSE numbers in the names
    from cross_ids import ids_in_name, metres
    wl, own_m = D['wl'], D['rules'].get('own_m', 5)
    grid = {}
    for i, r in enumerate(wl): grid.setdefault((round(r[3], 2), round(r[4], 2)), []).append(i)
    n_wl = n_id = 0
    for s in S:
        for v in s.get('inactive', []):
            if v.get('lat') is None or v.get('lon') is None: continue
            near = [i for dy in (-.01, 0, .01) for dx in (-.01, 0, .01) for i in grid.get((round(v['lat'] + dy, 2), round(v['lon'] + dx, 2)), [])
                    if metres(v['lat'], v['lon'], wl[i][3], wl[i][4]) <= own_m]
            if near: v['wl'] = sorted(set(near)); n_wl += 1
            ids = ids_in_name(v.get('name'), v.get('local'))
            if ids: v['ose'] = sorted(set(ids)); n_id += 1
    stat['inactive sources'] = f'{n_in} inactive sources in {sum(1 for s in S if s.get("inactive"))} systems; {n_wl} have a water-level well within {own_m} m; {n_id} name an OSE number'

    # ---- OSE regional system areas, RCAC alliances, Hermits Peak-Calf Canyon systems, by PWS ID ----
    for s in S:
        for k in ('wpr', 'dww', 'ose_status', 'ose_type', 'rcac', 'hpcc'): s.pop(k, None)
    n_r = 0
    for a in rows(REGIONAL, fields='Water_System_ID,WP_Region,Status_OSE,Sys_Type,DWWURL'):
        s = by_id.get((a.get('Water_System_ID') or '').strip())
        if not s: continue
        n_r += 1
        if a.get('WP_Region'): s['wpr'] = str(a['WP_Region']).strip()
        m = re.search(r'tinwsys_is_number=(\d+)', a.get('DWWURL') or '')
        if m: s['dww'] = int(m.group(1))   # NMED Drinking Water Watch system number; the page builds the link
        if (a.get('Status_OSE') or '').strip(): s['ose_status'] = a['Status_OSE'].strip()
        if (a.get('Sys_Type') or '').strip() not in ('', 'UNK'): s['ose_type'] = a['Sys_Type'].strip()
    meta = get(RCAC + '?f=json')
    n_rc = 0
    for L in meta.get('layers', []):
        for a in rows(f"{RCAC}/{L['id']}", fields='Water_Syst'):
            s = by_id.get((a.get('Water_Syst') or '').strip())
            if s: s['rcac'] = L['name'].strip(); n_rc += 1
    n_h = 0
    for a in rows(HPCC, fields='Water_Syst'):
        s = by_id.get((a.get('Water_Syst') or '').strip())
        if s: s['hpcc'] = True; n_h += 1
    stat['regional areas'] = f'{n_r} systems in OSE Regional Water System Areas; {n_rc} in an RCAC regionalization alliance; {n_h} Hermits Peak-Calf Canyon water systems'

    # ---- points of each system: supply wells, springs and intakes (and the service area for colonias) ----
    def pts(s):
        return [(w, Point(w['lon'], w['lat'])) for w in s['wells'] if w.get('lat') is not None and w.get('lon') is not None]

    def polys(gj, keep):
        out = []
        for f in gj:
            try:
                g = shape(f['geometry'])
                if not g.is_valid: g = g.buffer(0)
                out.append((g, keep(f['properties'])))
            except Exception: continue
        return out

    def area_geom(s):
        if not s.get('area'): return None
        try:
            g = shape({'type': 'MultiPolygon', 'coordinates': [[r] for r in s['area']]}); return g if g.is_valid else g.buffer(0)
        except Exception: return None

    # wildfires since 2000: the catalog's NMED copy of the NIFC perimeters has New Mexico fires only from 2019 on, so the years before
    # come from NIFC's own Interagency Fire Perimeter History; a fire in both (same name and year) is kept once
    fires, seen = [], set()
    for f in rows(NIFC_HIST, where='FIRE_YEAR_INT >= 2000', fields='INCIDENT,FIRE_YEAR_INT,GIS_ACRES', geom=True, box=True):
        p = f['properties']; nm, yr = (p.get('INCIDENT') or '').strip().title(), p.get('FIRE_YEAR_INT')
        if not yr or yr > int(time.strftime('%Y')) or (nm.upper(), yr) in seen: continue
        seen.add((nm.upper(), yr)); fires += polys([f], lambda p, nm=nm, yr=yr: [nm, int(yr), num(p.get('GIS_ACRES'))])
    lay = [l for l in get(FIRES + '?f=json')['layers'] if re.fullmatch(r'\d{4}', l['name'])]
    for L in lay:
        for f in rows(FIRES + str(L['id']), fields='name,year,acres', geom=True, box=True):
            p = f['properties']; nm, yr = (p.get('name') or '').strip().title(), int(p.get('year') or L['name'])
            if (nm.upper(), yr) in seen: continue
            seen.add((nm.upper(), yr)); fires += polys([f], lambda p, nm=nm, yr=yr: [nm, yr, num(p.get('acres'))])
    yrs = sorted({a[1] for _, a in fires})
    tree = STRtree([g for g, _ in fires])
    n_f = 0
    for s in S:
        s.pop('fires', None)
        hit = {}
        for w, p in pts(s):
            for i in tree.query(p):
                g, a = fires[int(i)]
                if g.contains(p):
                    hit.setdefault((a[0], a[1]), [a[0], a[1], a[2], []])[3].append(w['name'] or w['fid'])
        if hit: s['fires'] = sorted(hit.values(), key=lambda x: -x[1]); n_f += 1
    stat['wildfires'] = f'{len(fires)} fire perimeters {yrs[0]}-{yrs[-1]}; {n_f} systems have a source inside one'

    # colonias
    col = polys(rows(COLONIAS, fields='COLONIA,COUNTY,WATER,SEWER', geom=True), lambda p: [(p.get('COLONIA') or '').strip().title(), (p.get('WATER') or '').strip(), (p.get('SEWER') or '').strip()])
    ctree = STRtree([g for g, _ in col])
    n_c = 0
    for s in S:
        s.pop('colonias', None)
        found = {}
        geoms = [p for _, p in pts(s)] + ([area_geom(s)] if area_geom(s) is not None else [])
        for g0 in geoms:
            for i in ctree.query(g0):
                g, a = col[int(i)]
                if g.intersects(g0): found[a[0]] = a
        if found: s['colonias'] = sorted(found.values()); n_c += 1
    stat['colonias'] = f'{len(col)} HUD colonias; {n_c} systems have a supply well in one or a service area overlapping one'

    # CDC SVI at the system (service-area centre, else the middle of its supply wells)
    svi = polys(rows(SVI, fields='FIPS,LOCATION,RPL_THEMES,RPL_THEME1,RPL_THEME2,RPL_THEME3,RPL_THEME4', geom=True),
                lambda p: [p.get('FIPS'), p.get('RPL_THEMES'), [p.get('RPL_THEME1'), p.get('RPL_THEME2'), p.get('RPL_THEME3'), p.get('RPL_THEME4')]])
    stree = STRtree([g for g, _ in svi])
    n_s = 0
    for s in S:
        s.pop('svi', None)
        ag = area_geom(s); ps = pts(s)
        c = ag.representative_point() if ag is not None else (Point(sum(p.x for _, p in ps) / len(ps), sum(p.y for _, p in ps) / len(ps)) if ps else None)
        if c is None: continue
        for i in stree.query(c):
            g, a = svi[int(i)]
            if g.contains(c) and a[1] is not None and a[1] >= 0:
                s['svi'] = {'tract': a[0], 'all': round(a[1], 4), 'themes': [round(x, 4) if isinstance(x, (int, float)) and x >= 0 else None for x in a[2]]}; n_s += 1; break
    stat['svi'] = f'{len(svi)} census tracts; {n_s} systems placed in one'

    # declared groundwater basins and OSE water-right regulations at the supply wells
    bas = polys(rows(BASINS, fields='Basin,basin_desc', geom=True), lambda p: (p.get('basin_desc') or p.get('Basin') or '').strip())
    reg = polys(rows(REGS, fields='Name,alt_name,reg_type,requirements,doc_reference,effect_date,well_limit,dom_well_limit,Meters', geom=True),
                lambda p: {k: v for k, v in {'name': (p.get('Name') or p.get('alt_name') or '').strip(), 'type': (p.get('reg_type') or '').strip(),
                           'req': (p.get('requirements') or '').strip()[:600], 'doc': (p.get('doc_reference') or '').strip(), 'date': ymd(p.get('effect_date')),
                           'well_limit': p.get('well_limit'), 'meters': p.get('Meters')}.items() if v not in (None, '', ' ')})
    btree, rtree = STRtree([g for g, _ in bas]), STRtree([g for g, _ in reg])
    n_b = n_g = 0
    D['regs'], reg_ix = [], {}     # each regulation area once; systems list theirs by position
    for s in S:
        s.pop('basins', None); s.pop('regs', None)
        bs, rs = set(), {}
        for w, p in pts(s):
            if w.get('water') == 'SW': continue
            for i in btree.query(p):
                g, a = bas[int(i)]
                if a and g.contains(p): bs.add(a)
            for i in rtree.query(p):
                g, a = reg[int(i)]
                if a.get('name') and g.contains(p): rs[(a['name'], a.get('type', ''))] = a
        if bs: s['basins'] = sorted(bs); n_b += 1
        if rs:
            s['regs'] = []
            for a in sorted(rs.values(), key=lambda a: a['name']):
                j = json.dumps(a, sort_keys=True)
                if j not in reg_ix: reg_ix[j] = len(D['regs']); D['regs'].append(a)
                s['regs'].append(reg_ix[j])
            n_g += 1
    stat['basins and regulations'] = f'{n_b} systems in a declared groundwater basin; {n_g} with an OSE water-right regulation area at a supply well'

    # ---- NMED funding projects, by name and county ----
    idx = {}
    for s in S:
        c = core(s['name'])
        if c: idx.setdefault((c, kind(s['name']), s['county'].upper()), []).append(s)
    n_p = 0
    for s in S: s.pop('projects', None)
    for a in rows(CPB):
        hit = idx.get((core(a.get('COMMUNITY')), kind(a.get('COMMUNITY')), (a.get('COUNTY') or '').strip().upper()), [])
        if len(hit) != 1: continue
        st = re.sub(r'\s+', ' ', a.get('PROJECT_STATUS') or '').strip()
        hit[0].setdefault('projects', []).append({k: v for k, v in {'src': 'NMED CPB', 'prog': a.get('FUNDING_TYPE') or '', 'year': a.get('FUNDING_YEAR') or '',
            'no': a.get('PROJECT_NUMBER') or '', 'name': (a.get('PROJECT_NAME') or '').strip(), 'amt': num(a.get('AMOUNT_LESS_AIPP_IF_APPLICABLE')),
            'bal': num(a.get('BALANCE')), 'status': st[:300], 'by': a.get('COMMUNITY') or ''}.items() if v not in (None, '')})
        n_p += 1
    n_w = 0
    for L in (2, 4):
        for a in rows(WIT + str(L)):
            hit = idx.get((core(a.get('ENTITY_NAME')), kind(a.get('ENTITY_NAME')), (a.get('COUNTY') or '').strip().upper()), [])
            if len(hit) != 1: continue
            hit[0].setdefault('projects', []).append({k: v for k, v in {'src': 'Water infrastructure request', 'prog': a.get('SOURCE') or '',
                'name': re.sub(r'\s+', ' ', a.get('PROJECT_DESCRIPTION') or '').strip()[:400], 'amt': num(a.get('TOTAL_PROJECT_COST')),
                'req': num(a.get('FUNDING_REQUESTED')), 'secured': (a.get('OTHER_SECURED_FUNDING') or '').strip()[:200], 'by': a.get('ENTITY_NAME') or ''}.items() if v not in (None, '', 'None')})
            n_w += 1
    stat['projects'] = f'{n_p} NMED Construction Programs Bureau projects and {n_w} water infrastructure requests matched to {sum(1 for s in S if s.get("projects"))} systems by name and county'

    D['catalog'] = {'date': time.strftime('%Y-%m-%d'), 'valid_wr': sorted(VALID_WR), 'counts': stat}
    write_js(path, 'systems', D, 'build_water_systems.py, cross_ids.py and catalog_context.py')
    for k, v in stat.items(): log(f'  {k}: {v}')
    return stat


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--root', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    a = ap.parse_args()
    run(a.root)
