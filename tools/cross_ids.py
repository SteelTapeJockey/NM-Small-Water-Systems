"""Cross-reference every ID the sources share between supply wells, OSE well records and water-level wells.

The build first matches by place (NMED supply well within 5 m of an OSE record or a water-level well) and by owner and depth. This
step then follows the IDs, in every direction:

  * NMBGMR network well -> OSE record: NMBGMR gives many network wells an OSE well ID (OSEWellID). A water-level well tied to a supply
    well whose OSE well ID is another supply well's OSE record is that other supply well (it is moved there). A supply well with no
    OSE record gets the OSE record its water-level well names (La Joya: WL-0022 names RG-32310, owner La Joya MDWCA, 402 ft).
  * OSE record -> NMBGMR network well: a nearby water-level well whose OSE well ID is a supply well's OSE record is that supply well.
  * NMED source name -> OSE record: some NMED source names carry the OSE number ("WELL #4 (H-787)", "SEO # H-1827").
  * The OSE Meter Harvester's well-to-OSE crosswalk (OSE_Meter_Harvester/well_pod_match/well_pod_crosswalk.csv, built by its
    match_wells_to_pods.py and calibrated on 2,172 wells whose OSE number an agency recorded), when the file is there: links made
    by ID (ID_EXACT, ID_FILE, ID_FILE1, ID_TYPO, NMED) at high or medium confidence, and by place and depth (SPATIAL, PLSS) at high
    confidence, are used like NMBGMR's OSE well IDs. Its calibration is why IDs come first: a well and its own OSE record are a
    median 95 m apart, and the nearest OSE record is the right one only 49% of the time.
OSE writes its numbers one way (H-00685-S2, G-00234-POD6); NMBGMR and NMED write them loosely (H-00685 S-4, H-688-POD 7). Numbers are
written OSE's way before comparing; an ID that still isn't in OSE's list is not guessed: it is reported and its file's records near
the well are listed as candidates for the user to confirm. Where an ID link disagrees with a match by place, the match by place stays
(it is within 5 m), the ID's record is listed first among the candidates, and both are reported in D['id_review'].

Run by build_water_systems.py after merge_wells and link_pws_ids; can be run alone:  python tools/cross_ids.py
It reads NMBGMR's network, NMED's sources and OSE's well records live.
"""
import csv, json, math, os, re, sys, urllib.parse, urllib.request

W2W = 'https://gis.ose.nm.gov/server_s/rest/services/PODS/W2W_Well_PODs/MapServer/0/query'
CWLN = 'https://maps.nmt.edu/server/rest/services/Water/Water_Resources/MapServer/13/query'
NMED = 'https://mercator.env.nm.gov/server/rest/services/dwb/drinking_water_sources/FeatureServer/{}/query'
NEAR_FILE_M = 2000   # an unresolved ID's file: its records within this of the well are listed as candidates
XWALK_MAX_M = 1000   # a crosswalked water-level well is a supply well only within this of it (91% of agency-recorded pairs are)
XWALK_ID = {'ID_EXACT', 'ID_FILE', 'ID_FILE1', 'ID_TYPO', 'NMED'}
XWALK_EXACT = {'ID_EXACT', 'ID_TYPO'}   # only these (and NMBGMR's own OSE well ID) can move a well already tied to a supply well by place
XWALK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'OSE_Meter_Harvester', 'well_pod_match', 'well_pod_crosswalk.csv')
W2W_FIELDS = 'POD,Use,Owners,WellDepth_ft,PERF_Top_fbgs,PERF_Bot_fbgs,DTW_Initial_ft,SWL,FinishYear,PODStatus,PLSS_Located,Metered,EstimatedYield_GPM,Scanned_WellLog_Link'


def get(url, params, tries=4):
    for t in range(tries):
        try:
            req = urllib.request.Request(url + '?' + urllib.parse.urlencode(params), headers={'User-Agent': 'nm-small-water-systems'})
            with urllib.request.urlopen(req, timeout=90) as r: return json.load(r)
        except Exception:
            if t == tries - 1: raise


def all_rows(url, fields, where='1=1', page=1000, geom=False):
    out, off = [], 0
    while True:
        j = get(url, {'where': where, 'outFields': fields, 'returnGeometry': str(geom).lower(), 'outSR': 4326, 'resultOffset': off, 'resultRecordCount': page, 'f': 'json'})
        fs = j.get('features', []); out += fs
        if len(fs) < page and not j.get('exceededTransferLimit'): return out
        off += len(fs)


def norm_pod(s):
    """an OSE number written OSE's way: basin letters, the number to 5 digits, the suffix without spaces or dashes (H-00685-S2)"""
    s = re.sub(r'^(SEO|OSE)\s*#?\s*', '', str(s or '').strip().upper())
    m = re.match(r'([A-Z]{1,4})[\s_-]*0*(\d{1,6})(?:[\s_-]+([A-Z0-9][A-Z0-9\s-]*))?$', s)
    if not m: return None
    suf = re.sub(r'[\s-]', '', m.group(3) or '')
    return f'{m.group(1)}-{int(m.group(2)):05d}' + (f'-{suf}' if suf else '')


NAME_ID = re.compile(r'\b(?:SEO\s*#?\s*|OSE\s*#?\s*)?([A-Z]{1,3})[\s-]?(\d{3,6})((?:[\s-]*(?:POD\s?\d+|S[\s-]?\d*|[A-Z]\b|X\d+))?)')


def key(p):
    """a comparison key for an OSE number: OSE itself writes suffixes both ways (H-00685-S2, LRG-06356-S-2)"""
    p = norm_pod(p)
    return p and re.sub(r'[^A-Z0-9]', '', p.split('-', 2)[2] if p.count('-') >= 2 else '') .join([p.split('-')[0] + '-' + p.split('-')[1] + '|', ''])


def ids_in_name(*names):
    out = []
    for n in names:
        for m in NAME_ID.finditer(str(n or '').upper()):
            if m.group(1) in ('WELL', 'NO', 'TANK', 'NM', 'HWY', 'CC'): continue   # NM: a PWS ID; HWY: a highway
            p = norm_pod(m.group(1) + '-' + m.group(2) + (' ' + m.group(3) if m.group(3) else ''))
            if p: out.append(p)
    return out


def metres(lat1, lon1, lat2, lon2):
    return math.hypot((lon2 - lon1) * 111320 * math.cos(math.radians(lat1)), (lat2 - lat1) * 110570)


def num(v):
    try:
        x = float(v); return x if math.isfinite(x) else None
    except (TypeError, ValueError): return None


def read_js(path, key):
    return json.loads(open(path, encoding='utf-8').read().split(f'["{key}"] = ', 1)[1].rstrip().rstrip(';'))


def write_js(path, key, obj, by):
    js = json.dumps(obj, separators=(',', ':'), ensure_ascii=False)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(f'/* generated by tools/{by} - do not edit */\n(window.SWS_DATA = window.SWS_DATA || {{}})["{key}"] = ' + js + ';\n')


def pod_out(a, g, w, how, nm_by_pod):
    top, bot = num(a.get('PERF_Top_fbgs')), num(a.get('PERF_Bot_fbgs'))
    o = {'pod': a['POD'], 'm': round(metres(w['lat'], w['lon'], g['y'], g['x']), 1), 'how': how, 'use': a.get('Use') or '', 'owner': (a.get('Owners') or '').strip(),
         'depth': num(a.get('WellDepth_ft')), 'ptop': top if top and top > 0 else None, 'pbot': bot if bot and bot > 0 else None,
         'dtw0': num(a.get('DTW_Initial_ft')), 'swl': num(a.get('SWL')), 'year': a.get('FinishYear'), 'status': a.get('PODStatus') or '',
         'plss': a.get('PLSS_Located') == 1, 'metered': a.get('Metered') == 1, 'yield_gpm': num(a.get('EstimatedYield_GPM')), 'log': a.get('Scanned_WellLog_Link') or ''}
    if nm_by_pod.get(key(a['POD'])): o['nmbgmr'] = nm_by_pod[key(a['POD'])]
    return {k: v for k, v in o.items() if v not in (None, '', [], False) or k in ('m', 'how')}


def read_xwalk(path):
    """(source, id) -> (OSE number, 'crosswalk METHOD confidence') for the links this step trusts"""
    out = {}
    if not path or not os.path.exists(path): return out
    with open(path, newline='', encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            m, c, p = r.get('method') or '', r.get('confidence') or '', norm_pod(r.get('pod_file'))
            if p and ((m in XWALK_ID and c in ('high', 'medium')) or (m in ('SPATIAL', 'PLSS') and c == 'high')):
                out[(r['source'], str(r['id']))] = (p, f'crosswalk {m} {c}', m in XWALK_EXACT)
    return out


def run(root, xwalk_path=XWALK):
    path = os.path.join(root, 'data', 'water-systems.js')
    D = read_js(path, 'systems'); WL = D['wl']
    # NMBGMR network: point ID -> OSE number (written OSE's way), and back
    cw = {}
    for f in all_rows(CWLN, 'PointID,OSEWellID'):
        a = f['attributes']; p = norm_pod(a.get('OSEWellID'))
        if p and a.get('PointID'): cw[str(a['PointID']).upper()] = p
    nm_by_pod = {}
    for pid, p in cw.items(): nm_by_pod.setdefault(key(p), []).append(pid)
    xw = read_xwalk(xwalk_path)
    print(f'  cross_ids: {len(cw)} NMBGMR network wells with an OSE well ID; {len(xw)} crosswalk links used' + ('' if xw else ' (crosswalk file not found: ' + str(xwalk_path) + ')'))
    def wl_pods(i):   # OSE numbers given for a water-level well (any of its merged records): NMBGMR's OSE well ID, then the crosswalk
        r = WL[i]; recs = [(r[0], r[1])] + [(t[0], str(t[1])) for t in (r[12] if len(r) > 12 and r[12] else [])]
        out = {}
        for src, x in recs:
            if src == 'NMBGMR' and str(x).upper() in cw: out.setdefault(cw[str(x).upper()], (f'NMBGMR {x}', True))
            if (src, str(x)) in xw: p, how, exact = xw[(src, str(x))]; out.setdefault(p, (f'{x} ({how})', exact))
        return out
    # NMED source names -> OSE numbers: the names kept in the data file (FACILITY_NAME, and TINWSF_LOCAL_NAME as 'local'),
    # then NMED's service live for local names a data file built before Dec 11 doesn't have (skipped quietly if NMED is down)
    nmed = {}
    for s0 in D['systems']:
        for w in s0['wells']:
            ps = ids_in_name(w.get('name'), w.get('local'))
            if ps and w.get('fid'): nmed[str(w['fid'])] = ps
    if not any('local' in w for s0 in D['systems'] for w in s0['wells']):
        for lyr in (0, 1, 2):
            try:
                for f in all_rows(NMED.format(lyr), 'ST_ASGN_IDENT_CD,FACILITY_NAME,TINWSF_LOCAL_NAME', page=2000):
                    a = f['attributes']; ps = ids_in_name(a.get('FACILITY_NAME'), a.get('TINWSF_LOCAL_NAME'))
                    if ps and a.get('ST_ASGN_IDENT_CD'): nmed.setdefault(str(a['ST_ASGN_IDENT_CD']), ps)
            except Exception as e: print('  cross_ids: NMED layer', lyr, 'could not be read (' + str(e)[:80] + '); using the names in the data file', file=sys.stderr); break

    review, stats = [], {'water-level well moved to its supply well': 0, 'water-level well matched by OSE well ID': 0,
                         'OSE record from a water-level well': 0, "OSE record from NMED's name": 0, 'ID not in OSE list': 0, 'ID disagrees with match by place': 0}
    want = {}   # supply well -> [(OSE number, source text)]
    for s in D['systems']:
        pod_of = {}   # OSE number -> supply well index, for the matches already made
        for wi, w in enumerate(s['wells']):
            p = key((w.get('ose') or {}).get('pod'))
            if p: pod_of[p] = wi
        # water-level wells (own or nearby) whose OSE number is a supply well's OSE record: that supply well
        own = {o[0]: o for o in s['own']}
        for o in list(s['own']) + [[n[0], n[1], None, None] for n in s['near']]:
            for p, (pid, exact) in wl_pods(o[0]).items():
                wi = pod_of.get(key(p))
                if wi is None: continue
                w = s['wells'][wi]; r = WL[o[0]]; d = round(metres(w['lat'], w['lon'], r[3], r[4]), 1)
                if d > XWALK_MAX_M: continue
                cur = own.get(o[0])
                if cur and cur[3] == wi: continue
                if cur and not exact:
                    review.append({'system': s['id'], 'what': f'{r[1]} is tied to {s["wells"][cur[3]]["name"]} ({cur[2]}); {pid} gives OSE number {p}, the OSE record of {w["name"]}, but not as an exact ID: left where it is'})
                    continue
                stats['water-level well moved to its supply well' if cur else 'water-level well matched by OSE well ID'] += 1
                if cur: review.append({'system': s['id'], 'what': f'{r[1]} was tied to {s["wells"][cur[3]]["name"]} ({cur[2]}); {pid} gives OSE number {p}, the OSE record of {w["name"]}: moved there'})
                own[o[0]] = [o[0], d, f'OSE well ID {p} ({pid})', wi]
        s['own'] = sorted(own.values(), key=lambda o: WL[o[0]][8], reverse=True)
        s['near'] = [n for n in s['near'] if n[0] not in own]
        # OSE numbers named for each supply well: by its water-level well (NMBGMR) and by NMED's name
        for wi, w in enumerate(s['wells']):
            ps = []
            for o in s['own']:
                if o[3] == wi: ps += [(p, pid) for p, (pid, exact) in wl_pods(o[0]).items() if pod_of.get(key(p), wi) == wi]
            ps += [(p, "NMED's name for the source") for p in nmed.get(str(w.get('fid')), []) if pod_of.get(key(p), wi) == wi]
            if ps: want[(s['id'], wi)] = ps
    # look the OSE numbers up in OSE's list, file by file, comparing keys (separators in the suffix don't matter)
    files = sorted({p.split('-')[0] + '-' + p.split('-')[1] for ps in want.values() for p, _ in ps})
    by_file, found = {}, {}
    for fl in files:
        by_file[fl] = all_rows(W2W, W2W_FIELDS, where=f"POD LIKE '{fl}%'", geom=True)
        for f in by_file[fl]:
            k = key(f['attributes']['POD'])
            if k and k.split('|')[0] == fl: found.setdefault(k, f)
    sysd = {s['id']: s for s in D['systems']}
    for (sid, wi), ps in want.items():
        s = sysd[sid]; w = s['wells'][wi]; cur = (w.get('ose') or {}).get('pod')
        for p, src in ps:
            if cur and key(p) == key(cur): continue
            f = found.get(key(p))
            if f and norm_pod(f['attributes']['POD']) and key(f['attributes']['POD']) == key(cur or ''): continue
            if not f:
                stats['ID not in OSE list'] += 1
                file_ = re.match(r'[A-Z]+-\d{5}', p).group(0)
                near = [g for g in by_file.get(file_, []) if (key(g['attributes']['POD']) or '').split('|')[0] == file_
                        and metres(w['lat'], w['lon'], g['geometry']['y'], g['geometry']['x']) <= NEAR_FILE_M]
                review.append({'system': sid, 'what': f'{w["name"]}: {src} gives OSE number {p}, which is not in OSE\'s list; '
                               + (f'records of file {file_} near the well: {", ".join(g["attributes"]["POD"] for g in near)} (listed as candidates)' if near else f'no record of file {file_} within {NEAR_FILE_M} m')})
                for g in near:
                    if key(g['attributes']['POD']) == key(cur or '') or any(c['pod'] == g['attributes']['POD'] for c in w.get('cand', [])): continue
                    c = pod_out(g['attributes'], g['geometry'], w, 'candidate', nm_by_pod); c['id_note'] = f'{src} gives {p}, not in OSE\'s list; this is a record of the same file'
                    w.setdefault('cand', []).insert(0, c)
                continue
            rec = pod_out(f['attributes'], f['geometry'], w, f'OSE well ID from {src}', nm_by_pod)
            if cur:   # a match by place already: it stays; the ID's record goes first among the candidates
                stats['ID disagrees with match by place'] += 1
                review.append({'system': sid, 'what': f'{w["name"]}: already matched to {w["ose"]["pod"]} ({w["ose"]["how"]}), but {src} gives {f["attributes"]["POD"]}; the match stays, {f["attributes"]["POD"]} is listed first among the candidates'})
                w['cand'] = [c for c in w.get('cand', []) if c['pod'] != rec['pod']]
                rec['how'] = 'candidate'; rec['id_note'] = f'{src} gives this OSE number'
                w['cand'].insert(0, rec)
            else:
                w['ose'] = rec; cur = rec['pod']
                w['cand'] = [c for c in w.get('cand', []) if c['pod'] != rec['pod']]
                if not w['cand']: w.pop('cand', None)
                stats["OSE record from NMED's name" if src.startswith("NMED") else 'OSE record from a water-level well'] += 1
                # and the water-level wells NMBGMR files under that OSE number are this supply well
                for pid in nm_by_pod.get(key(rec['pod']), []):
                    for i, r in enumerate(WL):
                        if r[0] == 'NMBGMR' and r[1].upper() == pid and not any(o[0] == i for o in s['own']):
                            s['own'].append([i, round(metres(w['lat'], w['lon'], r[3], r[4]), 1), f'OSE well ID {rec["pod"]}', wi]); s['near'] = [n for n in s['near'] if n[0] != i]
    old = D.get('id_review') or []
    D['id_review'] = old + [r for r in review if r not in old]
    write_js(path, 'systems', D, 'build_water_systems.py and cross_ids.py')
    print('  cross_ids: ' + '; '.join(f'{k} {v}' for k, v in stats.items()))
    return stats, review


def run_all(root, xwalk_path=XWALK, passes=5):
    """repeat until nothing changes: a well matched in one pass can open links for the next"""
    path = os.path.join(root, 'data', 'water-systems.js'); D = read_js(path, 'systems'); D['id_review'] = []
    write_js(path, 'systems', D, 'build_water_systems.py and cross_ids.py')
    total = {}
    for n in range(passes):
        st, _ = run(root, xwalk_path)
        for k, v in st.items(): total[k] = total.get(k, 0) + v if k not in ('ID not in OSE list', 'ID disagrees with match by place') else v
        if not any(v for k, v in st.items() if k not in ('ID not in OSE list', 'ID disagrees with match by place')): break
    print('  cross_ids, all passes: ' + '; '.join(f'{k} {v}' for k, v in total.items()))
    return total, read_js(path, 'systems')['id_review']


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser(); ap.add_argument('--crosswalk', default=XWALK, help='the OSE Meter Harvester well_pod_crosswalk.csv')
    st, rv = run_all(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'), ap.parse_args().crosswalk)
    for r in rv:
        try: print('   ', r['system'], r['what'])
        except BrokenPipeError: break
