"""Metered pumping with the OSE Meter Harvester's anomaly screening, for data/water-systems.js.

The harvester (OSE_Meter_Harvester/pod_explorer.py) screens every NMWRRS diversion-meter reading and writes anomalies.csv:
negative entries, false rollovers, spikes, implausible pumping rates, negative or spiking annual totals, and so on. This step
gives each OSE record in the data file:

  pump   [[OSE year, as reported AF, cleaned AF], ...]
         as reported = OSE's Year/Amount table (diversion meters only; what annual_diversion_by_pod.csv holds)
         cleaned     = that year's posted readings summed, without the readings the harvester flags as bad for totals
                       (the same rule as the Water Use vs. Aquifer Conditions Explorer's "excluding flagged" totals)
  anom   [[type, OSE year, read date, AF, explanation], ...]   every significant anomaly, newest first
  anom_minor {type: count}                                     minor ones (estimated reads, catch-ups, backward readings)

Run by build_water_systems.py, or on its own after a new harvest, without rebuilding anything else:

    python tools/pumping_qc.py [--harvest ../OSE_Meter_Harvester/OSE_statewide]
"""
import argparse, csv, json, os, sys
from collections import defaultdict

BAD_FOR_TOTALS = {'NEG_CORRECTION', 'NEG_OTHER', 'ROLLOVER_SPIKE', 'SPIKE', 'IMPLAUSIBLE_RATE'}   # as in pod_explorer.py
MINOR = {'GAP_CATCHUP', 'READING_BACKWARD', 'ESTIMATED'}
csv.field_size_limit(10_000_000)


def num(v):
    try:
        x = float(v)
        return x if x == x and abs(x) != float('inf') else None
    except (TypeError, ValueError):
        return None


def load(harvest, pods):
    """Pumping and anomalies for the OSE records in `pods` (a set of POD ids)."""
    S = lambda f: os.path.join(harvest, f)
    if not os.path.exists(S('annual_diversion_by_pod.csv')):
        print('  no harvest found at', harvest, '(pumping left out)', file=sys.stderr); return {}, None
    rep = defaultdict(dict)
    with open(S('annual_diversion_by_pod.csv'), newline='', encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            if r['pod_file'] in pods and r['year']:
                v = num(r['diversion_af'])
                if v is not None: rep[r['pod_file']][int(float(r['year']))] = v
    have_screen = os.path.exists(S('anomalies.csv')) and os.path.exists(S('readings.csv')) and os.path.exists(S('meters.csv'))
    cln, anom, minor = defaultdict(lambda: defaultdict(float)), defaultdict(list), defaultdict(lambda: defaultdict(int))
    if have_screen:
        div = set()
        with open(S('meters.csv'), newline='', encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                if r['pod_file'] in pods and (r.get('meter_type') or '').strip().lower() == 'diversion': div.add((r['pod_file'], r['meter_idx']))
        with open(S('readings.csv'), newline='', encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                if (r['pod_file'], r['meter_idx']) in div and r['year']:
                    cln[r['pod_file']][int(float(r['year']))] += num(r['mtr_amount_af']) or 0.0
        with open(S('anomalies.csv'), newline='', encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                p = r['pod_file']
                if p not in pods: continue
                t, y, af = r['type'], (int(float(r['ose_year'])) if r['ose_year'] else None), num(r['amount_af'])
                if t in BAD_FOR_TOTALS and y is not None and r['read_date'] and af is not None:
                    cln[p][y] -= af   # a bad reading: out of the cleaned total
                if t in MINOR: minor[p][t] += 1; continue
                x = (r.get('explanation') or '').strip()
                anom[p].append([t, y, r['read_date'] or '', None if af is None else round(af, 3), x])
    else:
        print('  anomalies.csv / readings.csv / meters.csv not found: pumping is shown as reported, without the screening', file=sys.stderr)
    out = {}
    for p in pods:
        if p not in rep and p not in cln: continue
        yrs = sorted(set(rep.get(p, {})) | set(cln.get(p, {})))
        o = {'pump': [[y, round(rep[p][y], 3) if y in rep.get(p, {}) else None,
                       round(cln[p][y], 3) if have_screen and y in cln.get(p, {}) else (round(rep[p][y], 3) if y in rep.get(p, {}) else None)] for y in yrs]}
        if anom.get(p): o['anom'] = sorted(anom[p], key=lambda a: (a[1] or 0, a[2]), reverse=True)
        if minor.get(p): o['anom_minor'] = dict(minor[p])
        out[p] = o
    years = [y for o in out.values() for y, *_ in o['pump']]
    return out, (max(years) if years else None)


def harvest_date(harvest):
    """When the harvest ran: the newest of its files. The page treats the harvest's last year as partial unless the harvest ran in a later year."""
    t = [os.path.getmtime(os.path.join(harvest, f)) for f in ('annual_diversion_by_pod.csv', 'readings.csv') if os.path.exists(os.path.join(harvest, f))]
    import datetime
    return datetime.date.fromtimestamp(max(t)).isoformat() if t else None


def records(D):
    """Every OSE record in the data file (matched records and unconfirmed candidates)."""
    for s in D['systems']:
        for w in s['wells']:
            if w.get('ose'): yield w['ose']
            for c in w.get('cand', []): yield c


def apply(D, harvest):
    recs = list(records(D)); pods = {r['pod'] for r in recs}
    q, through = load(harvest, pods)
    if not q and not os.path.exists(os.path.join(harvest, 'annual_diversion_by_pod.csv')):
        return D
    for r in recs:
        for k in ('pump', 'anom', 'anom_minor'): r.pop(k, None)
        r.update(q.get(r['pod'], {}))
    D['harvest_through'] = through
    D['harvest_date'] = harvest_date(harvest)
    D['pump_cols'] = ['ose_year', 'reported_af', 'cleaned_af']
    n_a = sum(len(o.get('anom', [])) for o in q.values())
    print(f'  pumping: {len(q)} OSE records with meter totals, {n_a} significant meter anomalies on them')
    return D


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--harvest', default=os.path.join(here, '..', '..', 'OSE_Meter_Harvester', 'OSE_statewide'))
    ap.add_argument('--data', default=os.path.join(here, '..', 'data', 'water-systems.js'))
    a = ap.parse_args()
    text = open(a.data, encoding='utf-8').read()
    head, body = text.split('["systems"] = ', 1)
    D = json.loads(body.rstrip().rstrip(';'))
    apply(D, a.harvest)
    with open(a.data, 'w', encoding='utf-8') as fh:
        fh.write(head + '["systems"] = ' + json.dumps(D, separators=(',', ':'), ensure_ascii=False) + ';\n')
    sys.path.insert(0, here)
    from build_water_systems import stamp_index
    stamp_index(os.path.join(here, '..'), 'water-systems.js')
    print('updated', a.data, f'({os.path.getsize(a.data) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
