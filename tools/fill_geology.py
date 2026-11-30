"""The geologic unit (aquifer) each well draws on, where a source records it, for data/water-systems.js.

A nearby well stands in for a system's supply wells only if it taps the same aquifer. Until now the page judged that by total
depth alone. This step adds the geologic unit where it is recorded, so the page can match wells by unit first and fall back to
depth only where a unit is unknown. Units are USGS geologic-unit (aquifer) codes, e.g. 112SNTF = Santa Fe Group: three digits for
the geologic age, four letters for the unit, sometimes a sub-unit after (121TSUQsf). Wells are compared on the first seven
characters (the unit), so sub-units of one formation match.

Sources:
  water-level wells   NMBGMR well records (maps.nmt.edu, All Projects and the Collaborative Water Level Network): FormationZone,
                      by point ID; USGS Water Data API monitoring locations: aquifer_code (USGS wells, and ST2 wells named by
                      their USGS site number)
  supply wells        the unit of a water-level well at the supply well (one of the system's own wells), else the NMBGMR
                      record whose OSE well ID is the supply well's OSE record
  names               USGS aquifer-codes list (8,857 codes)

Writes D['wl_unit'] {well index: 'CODE1/CODE2'}, D['wl_unit_from'] {well index: 'nmbgmr' | 'usgs'}, on each supply well 'unit'
and 'unit_from', and D['unit_names'] {code: name}. Run by build_water_systems.py, or on its own (it changes nothing else):

    python tools/fill_geology.py
"""
import json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fill_wl_depths import get_json, NMT, USGS

CODES_URL = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections/aquifer-codes/items'
UNIT_RE = re.compile(r'^\s*(\d{3}[A-Za-z]{4})')


def units_of(raw):
    """'110ALVM/121TSUQsf' -> ['110ALVM', '121TSUQ'] (the unit, sub-units dropped); blanks and placeholders -> []."""
    out = []
    for part in re.split(r'[/,;+&]', str(raw or '')):
        m = UNIT_RE.match(part)
        if m:
            u = m.group(1).upper()
            if u not in out: out.append(u)
    return out


def pod_key(p):
    """OSE IDs as NMBGMR writes them ('RG-80207', 'RG 80207') and as OSE does ('RG-80207-POD1') -> 'RG-80207'."""
    s = str(p or '').strip().upper().replace(' ', '-')
    return re.sub(r'-(POD|S)\d*$', '', s)


def apply(D, log=print):
    wl, cols = D['wl'], D['wl_cols']
    I = {c: k for k, c in enumerate(cols)}
    si, ii, ni = I['source'], I['id'], I['name']
    unit, frm = {}, {}

    # NMBGMR well records: FormationZone by point ID, and by the OSE well ID they give
    by_pt, by_ose = {}, {}
    try:
        for layer in (13, 14):
            off = 0
            while True:
                j = get_json(NMT.format(layer), {'where': "FormationZone IS NOT NULL AND FormationZone <> ''", 'outFields': 'PointID,OSEWellID,FormationZone',
                                                 'returnGeometry': 'false', 'resultOffset': off, 'resultRecordCount': 1000, 'f': 'json'})
                fs = j.get('features', [])
                for f in fs:
                    a = f['attributes']; u = units_of(a.get('FormationZone'))
                    if not u: continue
                    by_pt.setdefault(str(a.get('PointID') or '').strip().upper(), u)
                    k = pod_key(a.get('OSEWellID'))
                    if len(k) > 2 and k not in ('X', 'NA', 'N/A'): by_ose.setdefault(k, u)
                if not fs or (not j.get('exceededTransferLimit') and len(fs) < 1000): break
                off += len(fs)
        for i, r in enumerate(wl):
            if r[si] == 'NMBGMR' and str(r[ii]).strip().upper() in by_pt:
                unit[i] = by_pt[str(r[ii]).strip().upper()]; frm[i] = 'nmbgmr'
        log(f'  NMBGMR well records: {len(by_pt)} with a unit; {sum(1 for v in frm.values() if v == "nmbgmr")} water-level wells given one')
    except Exception as e:
        log(f'  NMBGMR well records not reachable ({e}); skipped')

    # USGS monitoring locations: aquifer_code
    try:
        want = {}
        for i, r in enumerate(wl):
            if i in unit: continue
            sid, nm = str(r[ii]), str(r[ni]).replace(' ', '')
            if sid.startswith('USGS-'): want.setdefault(sid, []).append(i)
            elif nm.isdigit() and len(nm) == 15: want.setdefault('USGS-' + nm, []).append(i)
        ids, n = list(want), 0
        for k in range(0, len(ids), 100):
            j = get_json(USGS, {'f': 'json', 'id': ','.join(ids[k:k + 100]), 'properties': 'id,aquifer_code', 'skipGeometry': 'true', 'limit': 200})
            for f in j.get('features') or []:
                p = f['properties']; u = units_of(p.get('aquifer_code'))
                if u:
                    for i in want.get(p.get('id') or f.get('id'), []): unit[i] = u; frm[i] = 'usgs'; n += 1
            time.sleep(0.3)
        log(f'  USGS site records: {n} water-level wells given a unit ({len(ids)} looked up)')
    except Exception as e:
        log(f'  USGS Water Data API not reachable ({e}); skipped')

    # supply wells: a water-level well at the supply well, else the NMBGMR record naming its OSE record
    ns = {'own well': 0, 'nmbgmr by OSE ID': 0}
    for s in D['systems']:
        for wi, w in enumerate(s['wells']):
            w.pop('unit', None); w.pop('unit_from', None)
            own = [o[0] for o in s.get('own', []) if len(o) > 3 and o[3] == wi and o[0] in unit]
            if own:
                w['unit'] = '/'.join(unit[own[0]]); w['unit_from'] = 'water-level well at the supply well'; ns['own well'] += 1; continue
            o = w.get('ose') or {}
            u = by_ose.get(pod_key(o.get('pod'))) if o.get('pod') else None
            if u:
                w['unit'] = '/'.join(u); w['unit_from'] = 'NMBGMR record of its OSE well'; ns['nmbgmr by OSE ID'] += 1
    log(f'  supply wells given a unit: {ns["own well"]} from a water-level well at them, {ns["nmbgmr by OSE ID"]} from NMBGMR by OSE ID')

    # names of the codes in use, and which group each belongs to, from the USGS list. A unit is its four letters (the age
    # digits differ between agencies: 300YESO and 310YESO are both the Yeso Formation); a formation named "... of X Group" belongs
    # to X Group, so wells in a formation and wells in its group, or in another formation of it, count as the same aquifer.
    used = sorted({u for v in unit.values() for u in v} | {u for s in D['systems'] for w in s['wells'] for u in (w.get('unit') or '').split('/') if u})
    names, groups = {}, {}
    try:
        allc, off = {}, 0
        while True:
            j = get_json(CODES_URL, {'f': 'json', 'limit': 2000, 'offset': off})
            fs = j.get('features') or []
            for f in fs:
                nm = (f['properties'].get('aquifer_name') or '').strip()
                if nm: allc[f['properties'].get('id') or f['id']] = nm
            if len(fs) < 2000: break
            off += 2000
        by_letters, by_name = {}, {}
        for c, nm in allc.items():
            by_letters.setdefault(c[3:], nm); by_name.setdefault(nm.lower(), c[3:])
        for c in used:
            nm = allc.get(c) or by_letters.get(c[3:])
            if nm: names[c] = nm
            m = re.search(r'\bof (?:the )?([A-Z][A-Za-z .\'-]*? Group)\b', nm or '')
            g = by_name.get(m.group(1).lower()) if m else None
            if g and g != c[3:]: groups[c[3:]] = g
        log(f'  unit names: {len(names)} of {len(used)} codes named; {len(groups)} units placed in a group')
    except Exception as e:
        log(f'  USGS aquifer-code names not reachable ({e}); codes shown without names')

    D['wl_unit'] = {str(i): '/'.join(u) for i, u in unit.items()}
    D['wl_unit_from'] = {str(i): v for i, v in frm.items()}
    D['unit_names'] = names
    D['unit_groups'] = groups   # unit letters -> its group's letters, e.g. GRBG -> ARTS
    log(f'  water-level wells with a unit: {len(unit)} of {len(wl)}')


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
    try:
        from build_water_systems import stamp_index
        stamp_index(os.path.join(here, '..'), 'water-systems.js')
    except Exception as e:
        print('  bump the ?v= tag of data/water-systems.js in index.html by hand:', e, file=sys.stderr)


if __name__ == '__main__':
    main()
