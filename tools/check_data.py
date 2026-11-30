"""Check the tool's files before uploading them:  python tools/check_data.py

Looks for the problems that would break or mislead the published page: a damaged or shrunken data file, missing county and
watershed placements, negative pumping, files that index.html loads but that are missing, and the data file's size. Prints what
it found and exits with 1 when something needs fixing.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
MIN = {'systems': 900, 'supply wells': 2000, 'matched OSE records': 600, 'water-level wells': 10000}
MAX_MB = 15


def main():
    bad, notes = [], []
    path = os.path.join(ROOT, 'data', 'water-systems.js')
    try:
        D = json.loads(open(path, encoding='utf-8').read().split('["systems"] = ', 1)[1].rstrip().rstrip(';'))
    except Exception as e:
        print('data/water-systems.js cannot be read:', e); sys.exit(1)
    S = D['systems']
    n = {'systems': len(S), 'supply wells': sum(len(s['wells']) for s in S), 'matched OSE records': sum(1 for s in S for w in s['wells'] if w.get('ose')),
         'water-level wells': len(D['wl'])}
    for k, v in n.items():
        (bad if v < MIN[k] else notes).append(f'{k}: {v}' + (f' (expected at least {MIN[k]})' if v < MIN[k] else ''))
    if any(not s.get('huc10') for s in S) or not D.get('area_names'):
        bad.append('some systems have no HUC-10, or area names are missing: run python tools/build_areas.py')
    recs = [w['ose'] for s in S for w in s['wells'] if w.get('ose') and w['ose'].get('pump')]
    if recs and any(len(r) < 3 for o in recs for r in o['pump']):
        bad.append('pumping has no cleaned totals: run python tools/pumping_qc.py')
    neg = [(o['pod'], r[0]) for o in recs for r in o['pump'] if len(r) > 2 and r[2] is not None and r[2] < 0]
    if neg: bad.append(f'{len(neg)} negative cleaned pumping totals, for example {neg[:3]}')
    notes.append(f"pumping: {len(recs)} matched records with meter totals, {sum(len(o.get('anom', [])) for o in recs)} flagged meter readings, meters through {D.get('harvest_through')}")
    lp = os.path.join(ROOT, 'data', 'levels-annual.js')
    if not os.path.exists(lp): bad.append('data/levels-annual.js is missing: run python tools/build_levels.py')
    else:
        L = json.loads(open(lp, encoding='utf-8').read().split('["levels"] = ', 1)[1].rstrip().rstrip(';'))
        if L.get('wl_gen') != D.get('gen') or L.get('wl_n') != len(D['wl']):
            bad.append('data/levels-annual.js was built for another data/water-systems.js: run python tools/build_levels.py')
        else: notes.append(f"yearly water levels: {sum(1 for w in L['wells'] if w)} wells, built {L.get('gen')}")
    mb = os.path.getsize(path) / 1e6
    (bad if mb > MAX_MB else notes).append(f'data file {mb:.1f} MB' + (f' (over the {MAX_MB} MB limit)' if mb > MAX_MB else ''))
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    html = re.sub(r'<!--.*?-->', '', html, flags=re.S)   # switched-off scripts don't count
    for src in re.findall(r'(?:src|href)="((?:data|js|css)/[^"?]+)', html):
        if not os.path.exists(os.path.join(ROOT, src)): bad.append(f'index.html loads {src}, which is missing')
    for src in re.findall(r'(?:src|href)="((?:data|js|css)/[^"]+)"', html):
        if '?v=' not in src: notes.append(f'{src} has no ?v= tag (browsers may keep an old copy)')
    print('\n'.join('  ok  ' + x for x in notes))
    if bad:
        print('\n'.join('  FIX ' + x for x in bad)); sys.exit(1)
    print('Everything checked is fine.')


if __name__ == '__main__':
    main()
