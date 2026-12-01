"""Yearly water levels for the Summary tab: data/levels-annual.js. Run by build_water_systems.py at its end, or on its own:

    python tools/build_levels.py

Reads every depth-to-water reading in the NM Unified Water Data API in bulk (about 900,000 readings, a couple of minutes), keeps
the wells in data/water-systems.js (every well within 5 mi of a system), drops readings qualified as pumping or otherwise affected
or more than 25 ft (and 4 robust SDs) below the well's usual winter level (the same two rules as the page), and stores one value
per well per calendar year: the median of that year's readings, to 0.1 ft. The file records which water-systems.js it was built
for (its gen date and well count), and the page refuses a file built for another one.
The page loads the file only when the Summary tab is opened. It holds history, so it needs no regular updating: rebuild it when
convenient (for example with each OSE meter harvest) to add the latest readings.
"""
import json, math, os, re, sys, time, urllib.parse, urllib.request
from collections import defaultdict

API = 'https://die-pygeoapi-95715287188.us-central1.run.app/collections/nm_waterlevels_timeseries/items'
PAGE = 10000
FLAG = re.compile(r'pump|affect|foreign|recent|obstruct|nearby|inject|flowing|dry|invalid|equip|cascad', re.I)
NOT = re.compile(r'not affected', re.I)
PUMP_FT = 25


def fetch(url):
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'small-water-systems-build'}), timeout=300) as r:
                return json.load(r)
        except Exception as e:
            if t == 4: raise
            print('  retry', e, file=sys.stderr); time.sleep(5 * (t + 1))


def median(v):
    s = sorted(v); n = len(s); h = n // 2
    return s[h] if n % 2 else (s[h - 1] + s[h]) / 2


def not_pumped(rs):
    """(year, value) of the readings not taken as pumped: more than PUMP_FT ft and 4 robust SDs below the median of the well's
    winter readings (Nov-Mar) in the five years around (as markPumped in js/app.js)."""
    win = defaultdict(list)
    for y, m, v in rs:
        if m >= 11 or m <= 3: win[y + 1 if m >= 11 else y].append(v)
    st = {}
    for y in {r[0] for r in rs}:
        pool = [v for k in range(y - 2, y + 3) for v in win.get(k, [])]
        if len(pool) >= 3:
            md = median(pool); st[y] = (md, 1.4826 * median([abs(v - md) for v in pool]))
    for y, m, v in rs:
        s = st.get(y)
        if not (s and v - s[0] > max(PUMP_FT, 4 * s[1])): yield y, v


def run(root):
    data = os.path.join(root, 'data', 'water-systems.js')
    D = json.loads(open(data, encoding='utf-8').read().split('["systems"] = ', 1)[1].rstrip().rstrip(';'))
    idx = {(src, str(rid)): i for i, r in enumerate(D['wl']) for src, rid, *_ in [r[:2]] + (r[12] if len(r) > 12 else [])}   # merged records count for their well
    by = defaultdict(list); off, n_all, n_kept = 0, 0, 0
    print('Yearly water levels (NM Unified Water Data API, in bulk)…')
    while True:
        q = urllib.parse.urlencode({'f': 'json', 'limit': PAGE, 'offset': off, 'skipGeometry': 'true',
                                    'properties': 'source,id,date_measured,parameter_value,qualifier,parameter_name'})
        feats = fetch(API + '?' + q).get('features', [])
        for f in feats:
            p = f['properties']; n_all += 1
            i = idx.get((p.get('source'), str(p.get('id'))))
            if i is None or p.get('parameter_name') not in (None, 'depth_to_water_below_ground_surface'): continue
            ql = p.get('qualifier') or ''
            if ql and FLAG.search(ql) and not NOT.search(ql): continue
            try:
                v = float(p['parameter_value']); y = int(str(p['date_measured'])[:4])
            except (TypeError, ValueError, KeyError):
                continue
            if not math.isfinite(v) or v < -50 or v > 3000 or y < 1900: continue
            m = int(str(p['date_measured'])[5:7] or 6)
            by[i].append((y, m, v))
        off += len(feats)
        if off % 100000 < PAGE: print(f'  {off:,} readings read')
        if len(feats) < PAGE: break
    if n_all < 500000:
        raise RuntimeError(f'only {n_all:,} readings came back from the API; not writing the file')
    wells = [None] * len(D['wl'])
    for i, rs in by.items():
        yrs = defaultdict(list)
        for y, v in not_pumped(rs): yrs[y].append(v); n_kept += 1
        if not yrs: continue
        y0, y1 = min(yrs), max(yrs)
        wells[i] = [y0] + [round(median(yrs[y]), 1) if y in yrs else None for y in range(y0, y1 + 1)]
    out = {'gen': time.strftime('%Y-%m-%d'), 'wl_gen': D.get('gen'), 'wl_n': len(D['wl']), 'note': 'per well (index in water-systems.js wl): [first year, median depth to water ft per calendar year...]', 'wells': wells}
    js = json.dumps(out, separators=(',', ':'))
    with open(os.path.join(root, 'data', 'levels-annual.js'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('/* generated by tools/build_levels.py - do not edit */\n(window.SWS_DATA = window.SWS_DATA || {})["levels"] = ' + js + ';\n')
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from build_water_systems import stamp_index
    stamp_index(root, 'levels-annual.js')
    print(f'  {n_all:,} readings, {n_kept:,} kept for {sum(1 for w in wells if w)} wells; data/levels-annual.js {len(js) / 1e6:.1f} MB')


if __name__ == '__main__':
    run(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
