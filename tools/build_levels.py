"""Yearly water levels for the Summary tab: data/levels-annual.js. Run by build_water_systems.py at its end, or on its own:

    python tools/build_levels.py

Reads every depth-to-water reading in the NM Unified Water Data API in bulk (about 900,000 readings, a couple of minutes), keeps
the wells in data/water-systems.js (every well within 5 mi of a system), and leaves out, with the same rules as the page and every
other NM water app (nm_water_methods.py):
  - readings qualified as pumping or otherwise affected ("not affected" does not count);
  - readings deeper than 3,000 ft (water above land surface, a negative depth, is kept: flowing and artesian wells);
  - readings far from the well's own neighbouring readings (more than max(15 ft, 8 robust SDs) from the median within a year
    either side, wells with 8+ readings): this catches a wrong negative depth or a typo;
  - readings more than 25 ft (and 4 robust SDs) below the well's usual winter level (Nov-Feb, five winters around).
It stores one value per well per water year (October-September, named by the year it ends in): the median of the year's monthly
means, to 0.1 ft. The file records which water-systems.js it was built for (its gen date and well count), and the page refuses a
file built for another one.
The page loads the file only when the Summary tab is opened. It holds history, so it needs no regular updating: rebuild it when
convenient (for example with each OSE meter harvest) to add the latest readings.
"""
import datetime as dt
import json, os, sys, time, urllib.parse, urllib.request
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nm_water_methods as NMW   # the rules shared by every NM water app

PAGE = 10000


def fetch(path):
    """GET a page from the Weaver address, else the old Cloud Run address."""
    err = None
    for base in NMW.API_BASES:
        for t in range(4):
            try:
                req = urllib.request.Request(base + path, headers={'User-Agent': 'small-water-systems-build'})
                with urllib.request.urlopen(req, timeout=300) as r:
                    return json.load(r)
            except Exception as e:
                err = e
                print('  retry', base.split('/')[2], e, file=sys.stderr); time.sleep(5 * (t + 1))
    raise RuntimeError(f'the water-level API did not answer: {err}')


def run(root):
    data = os.path.join(root, 'data', 'water-systems.js')
    D = json.loads(open(data, encoding='utf-8').read().split('["systems"] = ', 1)[1].rstrip().rstrip(';'))
    idx = {(src, str(rid)): i for i, r in enumerate(D['wl']) for src, rid, *_ in [r[:2]] + (r[12] if len(r) > 12 else [])}   # merged records count for their well
    by = defaultdict(list); off, n_all = 0, 0
    print('Yearly water levels (NM Unified Water Data API, in bulk)…')
    while True:
        q = urllib.parse.urlencode({'f': 'json', 'limit': PAGE, 'offset': off, 'skipGeometry': 'true',
                                    'properties': 'source,id,date_measured,parameter_value,qualifier,parameter_name'})
        feats = fetch('/collections/nm_waterlevels_timeseries/items?' + q).get('features', [])
        for f in feats:
            p = f['properties']; n_all += 1
            i = idx.get((p.get('source'), str(p.get('id'))))
            if i is None or p.get('parameter_name') not in (None, 'depth_to_water_below_ground_surface'): continue
            if NMW.is_disturbed(p.get('qualifier')): continue
            try:
                v = float(p['parameter_value']); d = dt.date.fromisoformat(str(p['date_measured'])[:10])
            except (TypeError, ValueError, KeyError):
                continue
            if not NMW.is_plausible_depth(v) or d.year < 1900: continue
            by[i].append((d, v))
        off += len(feats)
        if off % 100000 < PAGE: print(f'  {off:,} readings read')
        if len(feats) < PAGE: break
    if n_all < 500000:
        raise RuntimeError(f'only {n_all:,} readings came back from the API; not writing the file')
    wells = [None] * len(D['wl']); n_kept = n_jump = n_pump = 0
    for i, rs in by.items():
        rs.sort()
        t = [d.toordinal() for d, _ in rs]; y = [d.year for d, _ in rs]; m = [d.month for d, _ in rs]; v = [x for _, x in rs]
        J = NMW.jump_flags(t, v)
        P = NMW.pumped_flags(y, m, v, J)
        keep = [k for k in range(len(v)) if not J[k] and not P[k]]
        n_jump += sum(J); n_pump += sum(P); n_kept += len(keep)
        yv = NMW.yearly_values([y[k] for k in keep], [m[k] for k in keep], [v[k] for k in keep])   # water years, median of monthly means
        if not yv: continue
        yrs = {r['year']: r['value'] for r in yv}
        y0, y1 = min(yrs), max(yrs)
        wells[i] = [y0] + [round(yrs[Y], 1) if Y in yrs else None for Y in range(y0, y1 + 1)]
    out = {'gen': time.strftime('%Y-%m-%d'), 'wl_gen': D.get('gen'), 'wl_n': len(D['wl']), 'methods': NMW.VERSION,
           'note': 'per well (index in water-systems.js wl): [first water year, depth to water ft per water year (Oct-Sep, median of monthly means)...]',
           'wells': wells}
    js = json.dumps(out, separators=(',', ':'))
    with open(os.path.join(root, 'data', 'levels-annual.js'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('/* generated by tools/build_levels.py - do not edit */\n(window.SWS_DATA = window.SWS_DATA || {})["levels"] = ' + js + ';\n')
    from build_water_systems import stamp_index
    stamp_index(root, 'levels-annual.js')
    print(f'  {n_all:,} readings; {n_kept:,} kept for {sum(1 for w in wells if w)} wells ({n_jump:,} jumps and {n_pump:,} likely pumped left out); '
          f'data/levels-annual.js {len(js) / 1e6:.1f} MB')


if __name__ == '__main__':
    run(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
