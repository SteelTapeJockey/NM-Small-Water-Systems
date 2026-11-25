/* NM Small Water Systems Drought Tool
   Data: data/water-systems.js (tools/build_water_systems.py): NMED community systems of up to 3,300 people, their supply wells and springs,
   each supply well's OSE well record (within 5 m, or owner and well depth agreeing within 250 m) with screens and metered pumping,
   unconfirmed OSE records nearby, and the wells with water-level readings at each supply well and within 5 mi.
   Live: each water-level well's readings (NM Unified Water Data API) when it is opened; this week's U.S. Drought Monitor map; PRISM
   precipitation (RCC-ACIS). Nothing here needs regular updating except the data file after an OSE meter harvest. */
(function(){
'use strict';
const D = (window.SWS_DATA || {}).systems;
const API = 'https://die-pygeoapi-95715287188.us-central1.run.app/collections';
const USDM_URL = 'https://services5.arcgis.com/0OTVzJS4K09zlixn/ArcGIS/rest/services/USDM_current/FeatureServer/0/query';
const DM_COLORS = ['#ffff00', '#fcd37f', '#ffaa00', '#e60000', '#730000'];
const DM_NAMES = ['abnormally dry', 'moderate drought', 'severe drought', 'extreme drought', 'exceptional drought'];
const MIN_BASE = 5;               // readings needed for a normal range
const STALE_MONTHS = 24;          // older latest readings get no current status
const PUMP_FT = 25;               // a reading this far below the usual winter level is taken as pumped
const TRIG_DEFAULT = {pWatch: 75, pWarn: 90, ftWatch: 50, ftWarn: 25, ftEmerg: 10, baseFrom: null, baseTo: null, dropPumped: true, years: 20};
const LEVELS = ['normal', 'watch', 'warning', 'emergency'];
const LEVEL_VAR = {normal: '--accent', watch: '--watch', warning: '--warn', emergency: '--emerg', none: '--muted'};
// map colours, the same in both themes (the basemaps are light): blues for monitoring, purple for none, so nothing clashes with
// the yellow-to-red of the status levels and the Drought Monitor
const MAPC = {own: '#1d4e89', near: '#78b2e0', gap: '#a23f9c', edge: 'rgba(20,28,20,.55)', ink: '#20291f', other: '#8a9285', old: '#b3b9ae'};
const MON_WORD = {own: 'supply well', near: 'nearby only', gap: 'none'};

// ---- small helpers -----------------------------------------------------------------------------------------------------------
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = (v, d) => v == null || !isFinite(v) ? '–' : (+v).toLocaleString(undefined, {maximumFractionDigits: d || 0, minimumFractionDigits: d ? Math.min(d, 1) : 0});
const dist = m => m < 160 ? Math.round(m) + ' m' : (m / 1609.344).toFixed(m < 16093 ? 1 : 0) + ' mi';
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const store = {get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }, set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }};
const today = (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());   // local, not UTC
// a request that gives up after `ms` (the water-level API can take half a minute to wake up; a dead service otherwise hangs forever)
async function fetchT(url, opts, ms){
  ms = ms || 45000; const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try{ const r = await fetch(url, Object.assign({}, opts || {}, {signal: c.signal})); if(!r.ok) throw new Error('HTTP ' + r.status); return r; }
  catch(e){ throw e.name === 'AbortError' ? new Error('no answer after ' + Math.round(ms / 1000) + ' s') : e; }
  finally{ clearTimeout(t); }
}
function hexA(hex, a){ const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if(!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function toast(msg){ const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600); }
function median(a){ if(!a.length) return NaN; const s = Float64Array.from(a).sort(), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
function pct(sorted, q){ if(!sorted.length) return NaN; const p = (sorted.length - 1) * q, i = Math.floor(p), f = p - i; return i + 1 < sorted.length ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i]; }
function theilSen(x, y){ const sl = []; for(let i = 0; i < x.length; i++) for(let j = i + 1; j < x.length; j++) if(x[j] !== x[i]) sl.push((y[j] - y[i]) / (x[j] - x[i])); return sl.length ? median(sl) : NaN; }
function pointInRing(x, y, ring){ let c = false; for(let i = 0, j = ring.length - 1; i < ring.length; j = i++){ const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if(((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; }
function bbox(r){ let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for(const p of r){ if(p[0] < a) a = p[0]; if(p[0] > c) c = p[0]; if(p[1] < b) b = p[1]; if(p[1] > d) d = p[1]; } return [a, b, c, d]; }
// today as a decimal year, and a time axis with whole-year ticks (shared by every time chart, so they line up)
function nowDec(){ const d = new Date(), y = d.getFullYear(); return y + (d - new Date(y, 0, 1)) / (new Date(y + 1, 0, 1) - new Date(y, 0, 1)); }
function timeAxis(min, max, narrow){
  const span = (max - min) * (narrow ? 2.2 : 1), step = span <= 12 ? 1 : span <= 30 ? 2 : span <= 70 ? 5 : span <= 140 ? 10 : 20, muted = cssv('--muted');
  return {type: 'linear', min, max, grid: {color: 'rgba(125,136,115,.2)'},
    ticks: {color: muted, maxRotation: 0, autoSkip: false, stepSize: step, callback: v => { const r = Math.round(v); return Math.abs(v - r) < 1e-6 && r % step === 0 ? String(r) : ''; }}};
}
const decLabel = v => { const y = Math.floor(v), m = Math.min(11, Math.floor((v - y) * 12)); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m] + ' ' + y; };
function downloadCsv(name, rows){
  const csv = rows.map(r => r.map(v => { if(v == null) return ''; let s = String(v); if(typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv'})); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// ---- data ----------------------------------------------------------------------------------------------------------------------
const KINDS = ['small', 'all', 'tm'];
// mutual domestic water consumers and water users associations, by name (the same rule as tools/build_water_systems.py); a subset of
// the small community systems, offered as a filter
const MDW_RE = /\b(MDWCA|MDWA|MDWUA|MDWC|MDW|MUTUAL|WUA|DWCA|MDWSA|MDWCSWA)\b|MUTUAL DOMESTIC|WATER USERS?\W+(ASSOCIATION|ASSOC|ASSN)\b|DOMESTIC WATER CONSUMERS/i;
// the Thornburg Monitoring network: the project's own monitored systems, listed in data/thornburg-network.js (empty until added)
const TM_DATA = (window.SWS_DATA || {}).thornburg || {};
const TM = new Map((TM_DATA.systems || []).map(x => typeof x === 'string' ? [x, {pws: x}] : (x && x.pws ? [x.pws, x] : null)).filter(Boolean));
const S = {sys: D ? D.systems : [], byId: new Map(), wl: D ? D.wl : [], sel: null, ref: null, map: null, layers: {}, drought: null, rows: [], readingsP: new Map(), lvl: new Map(),
  sort: store.get('swsSort', {k: 'name', dir: 1}),
  f: loadFilters()};
// the systems are chosen in the left panel: one area (where) and the filters (which); the right panel shows them
function defaultFilters(){ return {q: '', kind: 'small', mdw: false, size: '', type: '', office: '', pump: '', cand: false, radius: 2, since: 2020, monOff: [], dmOff: [], lvlOff: [], area: null,
  basemap: 'topo', lay: {all: false, areas: false, wells: false, dm: false, counties: false, huc8: false}}; }
function loadFilters(){
  const f = Object.assign(defaultFilters(), store.get('swsFilt', {}) || {}, {q: ''}), d = defaultFilters();
  if(!f.lay || typeof f.lay !== 'object') f.lay = d.lay;
  if(!Array.isArray(f.monOff)) f.monOff = []; if(!Array.isArray(f.dmOff)) f.dmOff = []; if(!Array.isArray(f.lvlOff)) f.lvlOff = [];
  if(f.gap === true) f.monOff = ['own', 'near'];   // settings saved by earlier versions
  if(f.kind === 'mdw'){ f.kind = 'small'; f.mdw = true; }
  delete f.gap; delete f.county;
  if(!KINDS.includes(f.kind)) f.kind = d.kind;
  if(f.area && !(f.area.k && (f.area.v || Array.isArray(f.area.rings)))) f.area = null;
  return f;
}
function saveFilters(){
  const o = Object.assign({}, S.f); delete o.q;
  if(o.area && o.area.rings && JSON.stringify(o.area.rings).length > 250000){ o.area = null; if(!S.bigAreaWarned){ S.bigAreaWarned = true; toast('This boundary is too large to remember; it lasts until the page is closed'); } }
  store.set('swsFilt', o);
}
// the view as a link: #<PWS ID>?k=small&mdw=1&r=2&s=2020&z=small&t=C&o=office&p=yes&m=gap&d=none&a=county:35055&cand=1&q=text
function viewHash(){ const f = S.f, p = new URLSearchParams(); p.set('k', f.kind); p.set('r', f.radius); p.set('s', f.since); if(f.mdw) p.set('mdw', 1);
  if(f.size) p.set('z', f.size); if(f.type) p.set('t', f.type); if(f.office) p.set('o', f.office); if(f.pump) p.set('p', f.pump); if(f.cand) p.set('cand', 1);
  if(f.monOff.length) p.set('m', f.monOff.join(',')); if(f.dmOff.length) p.set('d', f.dmOff.join(',')); if(f.lvlOff.length) p.set('l', f.lvlOff.join(','));
  if(f.area && f.area.v) p.set('a', f.area.k + ':' + f.area.v); if(f.q) p.set('q', f.q);
  return '#' + (S.sel ? encodeURIComponent(S.sel) : '') + '?' + p.toString(); }
function readHash(){ const h = location.hash.slice(1); if(!h) return null; const [id, q] = h.split('?'); const out = {id: decodeURIComponent(id || '')};
  if(q){ const p = new URLSearchParams(q), f = S.f, d = defaultFilters();
    f.kind = KINDS.includes(p.get('k')) ? p.get('k') : d.kind; f.mdw = p.get('mdw') === '1' || p.get('k') === 'mdw'; f.radius = Math.min(5, +p.get('r') || 2); f.since = +p.get('s') || 2020;
    f.size = p.get('z') || ''; f.type = p.get('t') || ''; f.office = p.get('o') || ''; f.pump = p.get('p') || ''; f.cand = p.get('cand') === '1'; f.q = p.get('q') || '';
    f.monOff = p.get('m') ? p.get('m').split(',') : (p.get('g') === '1' ? ['own', 'near'] : []); f.dmOff = p.get('d') ? p.get('d').split(',') : []; f.lvlOff = p.get('l') ? p.get('l').split(',') : [];
    const a = (p.get('a') || '').split(':');
    if(['county', 'huc8', 'huc10'].includes(a[0]) && a[1]) f.area = {k: a[0], v: a[1]};
    else if(p.get('c')){ const s = S.sys.find(x => x.county === p.get('c') && x.fips); f.area = s ? {k: 'county', v: s.fips} : null; }   // older links: c=County
    else if(f.area && f.area.v) f.area = null;
    out.filters = true; }
  return out; }
const SCOPE_POP = 3300;   // the project's scope: EPA very small and small community systems
const TYPE_NAMES = {C: 'community', NTNC: 'non-transient non-community', NC: 'transient non-community', NP: 'non-public'};
const cands = () => S.cands || (S.cands = new Set(store.get('swsCand', [])));
function setCand(id, on){ const c = cands(); on ? c.add(id) : c.delete(id); store.set('swsCand', [...c]); }
S.sys.forEach(s => { S.byId.set(s.id, s); s.mdw = MDW_RE.test(s.name); });
const WL = i => { const r = S.wl[i]; return {i, source: r[0], id: r[1], name: r[2], lat: r[3], lon: r[4], depth: r[5], n: r[6], first: r[7], last: r[8], slope: r[9], cat: r[10], p: r[11]}; };
const lastYr = i => +(S.wl[i][8] || '0').slice(0, 4);
const srcKey = (sys, w) => sys.id + '|' + (w.fid || w.name);
const choices = () => S.choices || (S.choices = store.get('swsMatch', {}));
function setChoice(k, v){ const c = choices(); if(v === undefined) delete c[k]; else c[k] = v; store.set('swsMatch', c); }
// the OSE record used for a source: the built-in match unless the user rejected it or accepted a nearby record
function oseOf(sys, w){
  const ch = choices()[srcKey(sys, w)];
  if(ch && ch.pod === null) return null;
  if(ch && ch.pod){ if(w.ose && w.ose.pod === ch.pod) return w.ose; const c = (w.cand || []).find(x => x.pod === ch.pod); if(c) return Object.assign({}, c, {how: 'accepted'}); }
  return w.ose || null;
}

// per-system figures for the list
function derive(){
  const radM = S.f.radius * 1609.344, since = S.f.since, cy = new Date().getFullYear();
  S.partialYr = D.harvest_through != null && D.harvest_through >= cy ? D.harvest_through : null;
  for(const sys of S.sys){
    let lat = 0, lon = 0; sys.wells.forEach(w => { lat += w.lat; lon += w.lon; }); sys.lat = lat / sys.wells.length; sys.lon = lon / sys.wells.length;
    sys.wells.forEach((w, wi) => { w._ose = oseOf(sys, w); w._own = sys.own.filter(o => o[3] === wi).map(o => o[0]); });
    const ownRecent = sys.own.filter(o => lastYr(o[0]) >= since), nearRecent = sys.near.filter(o => o[1] <= radM && lastYr(o[0]) >= since);
    sys._mon = ownRecent.length ? 'own' : (nearRecent.length ? 'near' : 'gap');
    sys._nearest = nearRecent[0] || null;
    const ref = ownRecent[0] || sys.own[0] || nearRecent[0] || null;
    sys._ref = ref ? ref[0] : null;
    sys._trend = ref && S.wl[ref[0]][9] != null ? S.wl[ref[0]][9] : null;
    pumpingOf(sys, cy);
    sys._dm = droughtAt(sys.lat, sys.lon);
  }
}

// ---- metered pumping ---------------------------------------------------------------------------------------------------------
// Each matched OSE record carries [OSE year, as reported AF, cleaned AF] (tools/pumping_qc.py): "cleaned" leaves out the readings
// the OSE Meter Harvester flags as bad for totals (negative entries, false rollovers, spikes, implausible rates), so the system's
// totals use it. Checks on the totals: years whose figure was corrected, meter anomalies, a last metered year long ago, gallons per
// person per day outside PUMP_CHECK, unusual years (more than oddFactor times, or less than 1/oddFactor of, the system's usual total in
// the years around), and a change computed only where it means something (see pumpChange).
const PUMP_CHECK = {lowGpcd: 20, highGpcd: 500, staleYears: 3, recentYears: 6, oddFactor: 5};
const ANOM = {   // the harvester's anomaly types (pod_explorer.py), with what each one means
  NEG_YEAR: ['Negative annual total', 'OSE\'s Year/Amount table shows a negative total for this meter and year, almost always a negative correction booked in a different OSE year than the reading it reverses.'],
  NEG_CORRECTION: ['Negative correction entry', 'A negative amount posted with flag C or a correction comment: OSE fixes an over-reported reading by adding a negative entry rather than editing the bad one.'],
  NEG_OTHER: ['Negative entry (unflagged)', 'A negative amount without a correction flag: often an unflagged correction or a reading that went backwards after a meter swap.'],
  ROLLOVER_SPIKE: ['False rollover spike', 'Booked as a register rollover but at least 50 times the meter\'s typical reading: about one full register of water that was never pumped.'],
  IMPLAUSIBLE_RATE: ['Implausible pumping rate', 'The amount over the days since the last reading implies more than 10,000 gpm sustained, beyond any single well: usually a unit or multiplier error.'],
  SPIKE: ['Spike against typical readings', 'One reading at least 20 times the meter\'s median and at least 50 AF, not explained by a long gap: usually a keying error, wrong multiplier or skipped digit.'],
  YEAR_SPIKE: ['Annual total spike', 'An annual total at least 10 times the meter\'s median year and at least 500 AF, usually from a reading-level spike.'],
  YTD_MISMATCH: ['Year table and readings disagree', 'OSE\'s Year/Amount table differs from the sum of that year\'s readings; the readings are generally more trustworthy and are what the cleaned total uses.'],
  GAP_CATCHUP: ['Catch-up after missed reads', 'A large amount after a long gap at a normal pumping rate: a lump sum covering missed reads (minor).'],
  READING_BACKWARD: ['Reading went backward', 'The meter reading decreased with no rollover or new-meter note; OSE usually books 0 AF. Probably an unrecorded meter swap (minor).'],
  ESTIMATED: ['Estimated reading', 'OSE flagged the reading as estimated (minor).']
};
const anomName = t => (ANOM[t] || [t])[0];
function pumpRows(o){ return (o && o.pump || []).map(r => ({y: r[0], rep: r[1], cln: r.length > 2 ? r[2] : r[1]})); }
function pumpingOf(sys, cy){
  const byYr = new Map(), repYr = new Map(), meters = new Map(), per = new Map(), anoms = []; let nPump = 0, nOse = 0;
  sys.wells.forEach(w => { const o = w._ose; if(!o) return; nOse++; if(!o.pump) return; nPump++; per.set(o.pod, new Map());
    pumpRows(o).forEach(r => { const v = r.cln != null ? r.cln : (r.rep || 0); byYr.set(r.y, (byYr.get(r.y) || 0) + v); repYr.set(r.y, (repYr.get(r.y) || 0) + (r.rep || 0));
      per.get(o.pod).set(r.y, v); if(!meters.has(r.y)) meters.set(r.y, new Set()); meters.get(r.y).add(o.pod); });
    (o.anom || []).forEach(a => anoms.push({pod: o.pod, well: w.name, t: a[0], y: a[1], d: a[2], af: a[3], x: a[4]})); });
  anoms.sort((a, b) => (b.y || 0) - (a.y || 0));
  sys._nOse = nOse; sys._nPump = nPump; sys._pumpYrs = byYr; sys._pumpRep = repYr; sys._anoms = anoms;
  const yrs = [...byYr.keys()].filter(y => y !== S.partialYr).sort((a, b) => a - b);
  // the latest year in which every meter that reported the year before reported too (at most two years passed over: a meter
  // that stopped for good should not hide the system's recent pumping for ever)
  let li = yrs.length - 1; const gaps = [];
  while(li > 0 && gaps.length < 2){ const miss = [...(meters.get(yrs[li - 1]) || [])].filter(p => !meters.get(yrs[li]).has(p)); if(!miss.length) break; gaps.push(`${yrs[li]} left out: no ${yrs[li]} figure for ${miss.join(', ')}`); li--; }
  if(gaps.length === 2 && li > 0 && [...(meters.get(yrs[li - 1]) || [])].some(p => !meters.get(yrs[li]).has(p))){ li = yrs.length - 1; gaps.length = 0; gaps.push('the meters reporting change from year to year'); }
  const last = li >= 0 ? yrs[li] : null;
  sys._pumpLast = last; sys._pumpAf = last != null ? byYr.get(last) : null;
  sys._gpcd = sys._pumpAf != null && sys.pop > 0 ? sys._pumpAf * 325851 / 365 / sys.pop : null;
  sys._pumpFixed = yrs.filter(y => Math.abs((repYr.get(y) || 0) - byYr.get(y)) > 0.01);
  // unusual years: far above or below the system's usual total in the years around (median of up to four years each side)
  const odd = new Map();
  yrs.forEach(y => { const near = yrs.filter(x => x !== y && Math.abs(x - y) <= 4).map(x => byYr.get(x)), m = median(near), v = byYr.get(y);
    if(near.length >= 3 && m > 0.5 && (v > PUMP_CHECK.oddFactor * m || v < m / PUMP_CHECK.oddFactor)) odd.set(y, v / m); });
  sys._pumpOdd = odd;
  pumpChange(sys, per, yrs, last, odd);
  // checks shown with the figures
  const F = [...gaps], since = (last || 0) - PUMP_CHECK.recentYears + 1, recent = last != null ? anoms.filter(a => a.y >= since) : [];
  if(last != null && last < cy - PUMP_CHECK.staleYears) F.push(`last metered in ${last}`);
  if(sys._gpcd != null && sys._gpcd < PUMP_CHECK.lowGpcd) F.push(`${fmt(sys._gpcd)} gal/person/day is implausibly low` + (nPump < sys.wells.filter(w => w.water !== 'SW').length ? ' (not every supply well is metered)' : ' (check the population or the meters)'));
  if(sys._gpcd != null && sys._gpcd > PUMP_CHECK.highGpcd) F.push(`${fmt(sys._gpcd)} gal/person/day is implausibly high (check the population or the meters)`);
  if(recent.length) F.push(`${recent.length} flagged meter reading${recent.length === 1 ? '' : 's'} since ${since}`);
  const oddRecent = [...odd].filter(([y]) => y >= since);
  if(oddRecent.length) F.push('unusual total' + (oddRecent.length === 1 ? '' : 's') + ': ' + oddRecent.map(([y, f]) => `${y} (${f === 0 ? 'nothing reported' : f >= 1 ? fmt(f, f < 10 ? 1 : 0) + ' times the usual' : 'about 1/' + fmt(1 / f, 0) + ' of the usual'})`).join(', '));
  const fixedRecent = sys._pumpFixed.filter(y => y >= since);
  if(fixedRecent.length) F.push(`OSE's totals corrected for ${fixedRecent.join(', ')}`);
  sys._pumpFlags = F;
}

// The pumping change, using as much of the record as stays comparable: the latest three years against the three before; failing that,
// two against two; ending at the latest year or the one before. Only the meters that reported in every year of the window count (so a
// meter added or dropped doesn't read as a change in pumping), and no unusual year may fall inside it.
function pumpChange(sys, per, yrs, last, odd){
  sys._pumpChg = null; sys._pumpChgWhy = '';
  if(last == null){ return; }
  for(const end of [last, last - 1]) for(const h of [3, 2]){
    const win = Array.from({length: 2 * h}, (_, i) => end - 2 * h + 1 + i);
    if(win.some(y => odd.has(y) || y === S.partialYr)) continue;
    const pods = [...per.keys()].filter(p => win.every(y => per.get(p).has(y))); if(!pods.length) continue;
    const tot = y => pods.reduce((t, p) => t + per.get(p).get(y), 0), mean = Y => Y.reduce((t, y) => t + tot(y), 0) / Y.length;
    const A = win.slice(0, h), B = win.slice(h), a = mean(A), b = mean(B); if(!(a > 0)) continue;
    sys._pumpChg = (b / a - 1) * 100;
    sys._pumpChgWhy = `mean of ${B[0]}–${B[h - 1]} against ${A[0]}–${A[h - 1]}` + (pods.length < per.size ? `, on the ${pods.length} of ${per.size} meters that reported in every one of those years` : '');
    return;
  }
  sys._pumpChgWhy = `no change: no run of four or more years, ending in ${last - 1} or ${last}, with the same meters reporting and no unusual year`;
}

// ---- Drought Monitor (current week) ----------------------------------------------------------------------------------------
async function loadDrought(){
  try{
    const p = new URLSearchParams({where: '1=1', geometry: '-109.1,31.3,-103,37.1', geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: 'DM,MapDate,ValidStart', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.01', geometryPrecision: '3', f: 'json'});
    const j = await (await fetchT(USDM_URL + '?' + p, null, 30000)).json(); if(j.error) throw new Error(j.error.message || 'error');
    S.drought = (j.features || []).map(f => { const rings = (f.geometry && f.geometry.rings) || []; return {dm: f.attributes.DM, date: f.attributes.MapDate || f.attributes.ValidStart, rings, bb: rings.map(bbox)}; });
    const dt = droughtDate(); $('pill-dm').innerHTML = 'Drought Monitor: <b>' + esc(dt || 'loaded') + '</b>';
  }catch(e){ console.warn('drought monitor', e); S.droughtErr = String(e.message || e); $('pill-dm').textContent = 'Drought Monitor: not reachable'; }
  S.sys.forEach(sys => { sys._dm = droughtAt(sys.lat, sys.lon); });
  renderList(); renderMapSystems(); if(S.f.lay.dm) renderLayers(); if(S.sel) renderDetail();
}
function droughtAt(lat, lon){
  if(!S.drought) return null;
  let best = -1;
  for(const f of S.drought){ if(f.dm <= best) continue; let inside = false;
    f.rings.forEach((r, i) => { const b = f.bb[i]; if(lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && pointInRing(lon, lat, r)) inside = !inside; });
    if(inside) best = f.dm; }
  return best;
}
const droughtDate = () => S.drought && S.drought[0] && S.drought[0].date ? new Date(S.drought[0].date).toISOString().slice(0, 10) : '';
function dmChip(dm){
  if(dm == null) return `<span class="dm none" title="${S.droughtErr ? 'Drought Monitor not reachable' : 'Loading'}">${S.droughtErr ? '?' : '…'}</span>`;
  if(dm < 0) return '<span class="dm none" title="Not in drought or abnormally dry this week">none</span>';
  return `<span class="dm" style="background:${DM_COLORS[dm]};${dm >= 3 ? 'color:#fff;' : ''}" title="U.S. Drought Monitor: ${DM_NAMES[dm]}">D${dm}</span>`;
}

// ---- the list --------------------------------------------------------------------------------------------------------------------
const COLS = [
  {k: 'name', t: 'System', title: 'System name, county and size'},
  {k: 'pop', t: 'People', title: 'Population served (NMED)'},
  {k: 'wells', t: 'Wells', title: 'Supply wells and springs (NMED) · how many are matched to an OSE well record'},
  {k: 'pump', t: 'Pumped AF', title: 'Metered pumping in the last complete OSE year, acre-feet, matched wells only'},
  {k: 'chg', t: 'Pump chg', title: 'Pumping, mean of the last 3 complete years against the 3 before'},
  {k: 'mon', t: 'Monitoring', title: 'Supply well: one of the system\'s supply wells has water-level readings. Otherwise the distance to the nearest other well measured in or after the chosen year. None: no such well within the chosen distance.'},
  {k: 'lvl', t: 'Level now', title: 'Water-level status at the system\'s chart well with its own triggers (normal, watch, warning, emergency); "old" when the latest reading is more than two years old. Worked out live, a few systems at a time, for the systems listed.'},
  {k: 'trend', t: 'Level ft/yr', title: 'Long-term water-level trend at the chart well (a monitored supply well, else the nearest nearby well), whole record, Mann-Kendall / Sen slope; positive = water getting deeper'},
  {k: 'dm', t: 'Drought', title: 'U.S. Drought Monitor category at the system this week'}
];
function sortVal(s, k){
  switch(k){
    case 'name': return s.name.toLowerCase(); case 'pop': return s.pop; case 'wells': return s.wells.length * 100 + s._nOse;
    case 'pump': return s._pumpAf == null ? -1 : s._pumpAf; case 'chg': return s._pumpChg == null ? -1e9 : s._pumpChg;
    case 'mon': return s._mon === 'own' ? -1 : (s._nearest ? s._nearest[1] : 1e9); case 'trend': return s._trend == null ? -1e9 : s._trend;
    case 'dm': return s._dm == null ? -2 : s._dm;
    case 'lvl': { const k = lvlKey(s); return k == null ? -3 : LVL_ORDER[k]; }
  }
  return 0;
}
const dmKey = s => s._dm == null ? null : s._dm < 0 ? 'none' : String(s._dm);
function inScope(s){ const k = S.f.kind; return k === 'all' || (k === 'tm' ? TM.has(s.id) : s.type === 'C' && s.pop <= SCOPE_POP); }
// a system passes every choice except, optionally, one facet (for that facet's counts)
function passes(s, skip){
  const f = S.f;
  if(!inScope(s) || !inArea(s)) return false;
  if((f.size && s.size !== f.size) || (f.type && s.type !== f.type) || (f.office && s.office !== f.office)) return false;
  if(f.pump && (f.pump === 'flag' ? !s._pumpFlags.length || !s._pumpYrs.size : (f.pump === 'yes') !== (s._pumpYrs.size > 0))) return false;
  if(f.cand && !cands().has(s.id)) return false;
  if(f.mdw && !s.mdw) return false;
  if(skip !== 'mon' && f.monOff.includes(s._mon)) return false;
  if(skip !== 'lvl' && f.lvlOff.length){ const k = lvlKey(s); if(k != null && f.lvlOff.includes(k)) return false; }
  if(skip !== 'dm' && f.dmOff.length){ const k = dmKey(s); if(k != null && f.dmOff.includes(k)) return false; }
  const q = (f.q || '').trim().toLowerCase();
  return !q || (s.name + ' ' + s.id + ' ' + s.county + ' ' + s.city).toLowerCase().includes(q);
}
function filtered(){ return S.sys.filter(s => passes(s)); }
const KIND_NOTE = {small: 'Community systems serving up to 3,300 people (EPA very small and small): the project\'s scope.', all: 'Every public water system in NMED\'s source layers, all types and sizes.'};
function renderFacets(){
  const mc = {own: 0, near: 0, gap: 0}, dc = {none: 0, 0: 0, 1: 0, 2: 0, 3: 0, 4: 0};
  S.sys.forEach(s => { if(passes(s, 'mon')) mc[s._mon]++; if(passes(s, 'dm')){ const k = dmKey(s); if(k != null) dc[k]++; } });
  const f = S.f, row = (attr, k, label, n) => `<label class="chk"><input type="checkbox" ${attr}="${k}" ${f[{'data-mon': 'monOff', 'data-dm': 'dmOff', 'data-lvl': 'lvlOff'}[attr]].includes(k) ? '' : 'checked'}>${label}<span class="cnt">${n.toLocaleString()}</span></label>`;
  $('f-mon').innerHTML = row('data-mon', 'own', '<span class="tag own">supply well</span><span class="lbl">a supply well is measured</span>', mc.own)
    + row('data-mon', 'near', `<span class="tag near">nearby only</span><span class="lbl">a well within ${f.radius} mi</span>`, mc.near)
    + row('data-mon', 'gap', '<span class="tag gap">none</span><span class="lbl">nothing measured</span>', mc.gap);
  $('f-dm').innerHTML = !S.drought ? `<p class="hint">${S.droughtErr ? 'The Drought Monitor could not be reached.' : 'Loading this week\'s map…'}</p>`
    : row('data-dm', 'none', '<span class="dm none">none</span><span class="lbl">not dry</span>', dc.none) + [0, 1, 2, 3, 4].map(k => row('data-dm', String(k), dmChip(k) + `<span class="lbl">${DM_NAMES[k]}</span>`, dc[k])).join('');
  const lc = {emergency: 0, warning: 0, watch: 0, normal: 0, old: 0, nostatus: 0}; let pend = 0;
  S.sys.forEach(s => { if(!passes(s, 'lvl')) return; const k = lvlKey(s); if(k == null) pend++; else lc[k]++; });
  $('f-lvl').innerHTML = LVL_KEYS.map(([k, label]) => row('data-lvl', k, label, lc[k])).join('') + (pend ? `<p class="hint">Checking ${pend.toLocaleString()} more…</p>` : '');
  const nF = [f.mdw, f.size, f.type, f.office, f.pump, f.cand, f.monOff.length, f.dmOff.length, f.lvlOff.length].filter(Boolean).length;
  $('filt-badge').textContent = nF ? '(' + nF + ')' : '';
  $('kind-note').textContent = f.kind === 'tm' ? (TM.size ? `The project's own monitoring network: ${TM.size} system${TM.size === 1 ? '' : 's'}, listed in data/thornburg-network.js.` : 'The project\'s own monitoring network. No systems have been added yet; list their PWS IDs in data/thornburg-network.js.') : KIND_NOTE[f.kind];
}
const LVL_ORDER = {emergency: 4, warning: 3, watch: 2, normal: 1, old: 0, nostatus: -1};
const LVL_KEYS = [['emergency', '<span class="lv emergency">emergency</span>'], ['warning', '<span class="lv warning">warning</span>'], ['watch', '<span class="lv watch">watch</span>'],
  ['normal', '<span class="lv normal">normal</span>'], ['old', '<span class="lv old">old</span><span class="lbl">no reading in two years</span>'], ['nostatus', '<span class="lv nostatus">–</span><span class="lbl">no well, or too few readings</span>']];
const isCurrent = i => { const d = new Date(); d.setMonth(d.getMonth() - STALE_MONTHS); return (S.wl[i][8] || '') >= d.toISOString().slice(0, 10); };
function lvlResult(st, i){ return st.stale ? {level: 'old', last: st.last && st.last.last, i} : {level: st.level === 'none' ? 'nostatus' : st.level, last: st.last && st.last.last, i, rank: st.rank}; }
function lvlKey(s){ const r = S.lvl.get(s.id); if(!r) return null; return r.level === 'pending' ? null : r.level === 'error' ? 'nostatus' : r.level; }
function lvlCell(s){
  const r = S.lvl.get(s.id); if(!r || r.level === 'pending') return '<span class="lv pend" title="Checking…">…</span>';
  if(r.level === 'error') return `<span class="lv nostatus" title="Could not load the readings: ${esc(r.err)}">?</span>`;
  if(r.level === 'nostatus') return `<span class="lv nostatus" title="${r.i == null ? 'No well with water-level readings' : 'Too few readings for a status'}">–</span>`;
  const w = r.i != null ? WL(r.i) : null, why = w ? `${w.name}, latest reading ${r.last || w.last}` : '';
  return `<span class="lv ${r.level}" title="${esc(why)}">${r.level}</span>`;
}
// what the system page would show with its default chart well and this system's triggers
async function levelNow(sys){
  const i = refDefault(sys); if(i == null) return {level: 'nostatus', i: null};
  if(!isCurrent(i)) return {level: 'old', i, last: S.wl[i][8]};
  const trig = trigOf(sys.id), series = monthly(await readingsOf(i), trig.dropPumped), intake = intakeForRef(sys, i);
  return lvlResult(status(series, trig, intake && intake.ft), i);
}
function queueLevels(){
  if(S.lvlRun) return; S.lvlRun = true;
  const next = () => S.rows.find(s => !S.lvl.has(s.id));
  const worker = async () => { for(let s = next(); s; s = next()){ const gen = S.lvlGen; S.lvl.set(s.id, {level: 'pending'});
    let r; try{ r = await levelNow(s); }catch(e){ r = {level: 'error', err: String(e.message || e)}; }
    if(gen === S.lvlGen) S.lvl.set(s.id, r); scheduleLvl(); } };   // settings changed meanwhile: the result is dropped and redone
  Promise.all([worker(), worker(), worker(), worker()]).then(() => { S.lvlRun = false; scheduleLvl(); if(next()) queueLevels(); });
}
function scheduleLvl(){ if(S.lvlT) return; S.lvlT = setTimeout(() => { S.lvlT = null; if(S.sort.k === 'lvl' || S.f.lvlOff.length) renderList(); else { updateLvlCells(); renderFacets(); } }, 500); }
function updateLvlCells(){ document.querySelectorAll('#list tbody tr[data-id]').forEach(tr => { const s = S.byId.get(tr.dataset.id), td = tr.querySelector('td.lvlc'); if(s && td) td.innerHTML = lvlCell(s); }); }
function monCell(s){
  if(s._mon === 'own') return '<span class="tag own" title="One of the system\'s supply wells has water-level readings">supply well</span>';
  if(s._nearest){ const w = WL(s._nearest[0]); return `<span title="No supply well measured. Nearest other well measured in or after ${S.f.since}: ${esc(w.name)} (${esc(w.source)}), last reading ${esc(w.last)}"><span class="tag near">${dist(s._nearest[1])}</span> <small class="yr">${w.last.slice(0, 4)}</small></span>`; }
  return `<span class="tag gap" title="No well within ${S.f.radius} mi measured in or after ${S.f.since}">none</span>`;
}
function renderList(){
  const {k, dir} = S.sort;
  document.querySelector('#list thead').innerHTML = '<tr>' + COLS.map(c => `<th data-k="${c.k}" title="${esc(c.title)}" class="${c.k === k ? 'sorted' : ''}">${c.t}${c.k === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr>';
  const rows = filtered().sort((a, b) => { const x = sortVal(a, k), y = sortVal(b, k); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.name.localeCompare(b.name); });
  S.rows = rows;
  document.querySelector('#list tbody').innerHTML = rows.map(s => { const tr = s._trend, chg = s._pumpChg == null ? null : Math.round(s._pumpChg);
    return `<tr data-id="${esc(s.id)}" tabindex="0" class="${S.sel === s.id ? 'cur' : ''}">
      <td class="nm">${cands().has(s.id) ? '<span class="star" title="Candidate">★</span> ' : ''}${esc(s.name)}<small>${esc(s.county)} · ${s.size}${s.type !== 'C' ? ' · ' + (TYPE_NAMES[s.type] || s.type) : ''}${s.mdw && !S.f.mdw ? ' · mutual domestic' : ''}${TM.has(s.id) && S.f.kind !== 'tm' ? ' · Thornburg Monitoring' : ''}</small></td>
      <td>${fmt(s.pop)}</td>
      <td title="${s.wells.length} supply wells and springs (NMED), ${s._nOse} matched to an OSE well record, ${s._nPump} with metered pumping">${s.wells.length}<span style="color:var(--muted)"> · ${s._nOse}</span></td>
      <td title="${s._pumpLast ? esc(['OSE year ' + s._pumpLast + ', ' + s._nPump + ' of ' + s.wells.length + ' supply wells metered; flagged meter readings left out', ...s._pumpFlags].join('\n')) : 'No metered pumping found'}">${s._pumpAf == null ? '–' : `${s._pumpFlags.length ? '<span class="pflag" aria-label="pumping data checks">⚠</span> ' : ''}${fmt(s._pumpAf, s._pumpAf < 10 ? 1 : 0)} <small class="yr${s._pumpLast < new Date().getFullYear() - PUMP_CHECK.staleYears ? ' old' : ''}">${s._pumpLast}</small>`}</td>
      <td class="${chg > 10 ? 'up' : chg < -10 ? 'down' : ''}" title="${esc(s._pumpChgWhy)}">${chg == null ? '–' : (chg > 0 ? '+' : '') + fmt(chg || 0) + '%'}</td>
      <td>${monCell(s)}</td>
      <td class="lvlc">${lvlCell(s)}</td>
      <td class="${tr > 0.5 ? 'up' : tr < -0.5 ? 'down' : ''}" title="${s._ref != null ? 'Chart well ' + esc(WL(s._ref).name) + (WL(s._ref).cat ? ', ' + esc(WL(s._ref).cat) : '') : 'No well with readings'}">${tr == null ? '–' : (tr > 0 ? '+' : '') + fmt(tr, 2)}</td>
      <td>${dmChip(s._dm)}</td></tr>`; }).join('') || `<tr><td colspan="${COLS.length}" class="list-empty">${S.f.kind === 'tm' && !TM.size ? '<b>The Thornburg Monitoring network has no systems yet.</b><br>They will be listed here once their PWS IDs are added to <code>data/thornburg-network.js</code>.' : S.f.area && !S.areaReady ? 'Loading the area…' : 'No systems match this area and these filters.'}</td></tr>`;
  const gap = rows.filter(s => s._mon === 'gap').length, own = rows.filter(s => s._mon === 'own').length;
  $('cand-n').textContent = cands().size ? '(' + cands().size + ')' : '';
  $('count').innerHTML = `<span><b>${rows.length.toLocaleString()}</b> system${rows.length === 1 ? "" : "s"} · <b>${rows.reduce((t, s) => t + s.pop, 0).toLocaleString()}</b> people</span>
    <span title="Monitoring: wells within ${S.f.radius} mi measured in or after ${S.f.since}"><span class="tag own">supply well</span> ${own} · <span class="tag near">nearby only</span> ${rows.length - own - gap} · <span class="tag gap">none</span> ${gap}</span>`;
  $('list-badge').textContent = '(' + rows.length.toLocaleString() + ')';
  const a = S.f.area;
  $('side-sum').innerHTML = `<span><b>${rows.length.toLocaleString()}</b> system${rows.length === 1 ? '' : 's'} · <b>${rows.reduce((t, s) => t + s.pop, 0).toLocaleString()}</b> people${a ? ' · ' + esc(areaName(a)) : ''}</span><span class="spacer"></span><button type="button" class="linkbtn" id="sum-open">Show the list ›</button>`;
  renderFacets(); queueLevels();
}

// ---- map ----------------------------------------------------------------------------------------------------------------------------
// basemaps as in the Groundwater Chemistry Explorer: light gray switches to dark gray in the dark theme
const BASEMAPS = {
  light: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  dark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  topo: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  imagery: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
};
const COUNTY_URL = 'https://services3.arcgis.com/btGPJYeJkAc5Bpuh/ArcGIS/rest/services/Counties/FeatureServer/0/query?where=GEOID+LIKE+%2735%25%27&outFields=NAME,GEOID&outSR=4326&f=geojson&geometryPrecision=4';
const HUC8_URL = "https://hydrowfs.nationalmap.gov/arcgis/rest/services/wbd/MapServer/4/query?where=states+LIKE+'%25NM%25'&outFields=huc8,name,states&outSR=4326&f=geojson&geometryPrecision=4";
// ---- the area: one county, HUC-8, HUC-10, drawn area or uploaded boundary at a time ----------------------------------------
// Counties and watersheds are matched by where the system is (the middle of its supply wells, placed by the build script);
// drawn and uploaded areas by a point-in-polygon test of the same point.
const WBD = 'https://hydrowfs.nationalmap.gov/arcgis/rest/services/wbd/MapServer/';
const AREA_KIND = {county: 'County', huc8: 'HUC-8 subbasin', huc10: 'HUC-10 watershed', draw: 'Drawn area', file: 'Boundary file'};
const huc8Names = {};
const AREA_NAMES = (D && D.area_names) || {};
function countyName(f){ return AREA_NAMES[f] || ((S.sys.find(s => s.fips === f) || {}).county || f) + ' County'; }
function areaName(a){
  if(!a) return '';
  if(a.k === 'county') return countyName(a.v);
  if(a.k === 'huc8') return (huc8Names[a.v] ? huc8Names[a.v] + ' ' : '') + '(HUC-8 ' + a.v + ')';
  if(a.k === 'huc10') return AREA_NAMES[a.v] || 'HUC-10 ' + a.v;
  return a.name || AREA_KIND[a.k];
}
function prepArea(){ const a = S.f.area; S.areaPoly = a && a.rings ? a.rings.map(r => ({r, b: bbox(r)})) : null; S.areaReady = true; }
function inArea(s){
  const a = S.f.area; if(!a) return true;
  if(a.k === 'county') return s.fips === a.v;
  if(a.k === 'huc8') return (s.huc10 || '').startsWith(a.v);
  if(a.k === 'huc10') return s.huc10 === a.v;
  if(!S.areaPoly) return true;
  let c = false; for(const {r, b} of S.areaPoly) if(s.lon >= b[0] && s.lon <= b[2] && s.lat >= b[1] && s.lat <= b[3] && pointInRing(s.lon, s.lat, r)) c = !c;
  return c;
}
function setArea(a, zoom){
  S.f.area = a; prepArea(); saveFilters(); syncAreaControls(); if(S.redraw) S.redraw(); drawArea(zoom !== false);
}
function syncAreaControls(){
  const a = S.f.area;
  $('a-county').value = a && a.k === 'county' ? a.v : ''; $('a-huc8').value = a && a.k === 'huc8' ? a.v : ''; $('a-huc10').value = a && a.k === 'huc10' ? a.v : '';
  const box = $('area-now'); box.classList.toggle('on', !!a);
  box.innerHTML = a ? `<span><b>${esc(AREA_KIND[a.k])}:</b> ${esc(areaName(a))}</span><span class="spacer"></span><button type="button" class="linkbtn" id="area-zoom">Zoom to it</button><button type="button" class="linkbtn" id="area-clear">✕ Clear</button>`
    : 'No area chosen: all of New Mexico.';
}
function fillAreaOptions(){
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`, sorted = (codes, name) => codes.map(c => [c, name(c)]).sort((x, y) => x[1].localeCompare(y[1]));
  const fips = [...new Set(S.sys.map(s => s.fips).filter(Boolean))], h10 = [...new Set(S.sys.map(s => s.huc10).filter(Boolean))], h8 = [...new Set(h10.map(h => h.slice(0, 8)))];
  $('a-county').innerHTML = '<option value="">Choose a county…</option>' + sorted(fips, countyName).map(([c, n]) => opt(c, n)).join('');
  $('a-huc8').innerHTML = '<option value="">Choose a subbasin…</option>' + sorted(h8, c => huc8Names[c] ? huc8Names[c] + ' · ' + c : c).map(([c, n]) => opt(c, n)).join('');
  $('a-huc10').innerHTML = '<option value="">Choose a watershed…</option>' + sorted(h10, c => AREA_NAMES[c] || c).map(([c, n]) => opt(c, n)).join('');
  return h8;
}
async function loadHuc8Names(codes){
  try{
    const url = WBD + '4/query?where=' + encodeURIComponent('huc8 IN (' + codes.map(c => "'" + c + "'").join(',') + ')') + '&outFields=huc8,name&returnGeometry=false&f=json';
    const j = await (await fetch(url)).json(); (j.features || []).forEach(f => { huc8Names[f.attributes.huc8] = f.attributes.name; });
    fillAreaOptions(); syncAreaControls(); renderList();
  }catch(e){ console.warn('HUC-8 names', e); }
}
async function drawArea(zoom){
  const g = S.layers.area, a = S.f.area, tok = (S.areaTok = (S.areaTok || 0) + 1); g.clearLayers(); if(!a) return;
  let gj = null;
  try{
    if(a.rings) gj = {type: 'Polygon', coordinates: a.rings};
    else if(a.k === 'county'){ const all = await geo(COUNTY_URL); gj = {type: 'FeatureCollection', features: (all.features || []).filter(f => String(f.properties.GEOID) === a.v)}; }
    else gj = await geo(WBD + (a.k === 'huc8' ? 4 : 5) + '/query?where=' + encodeURIComponent(a.k + "='" + a.v + "'") + '&outFields=' + a.k + ',name&outSR=4326&f=geojson&geometryPrecision=4');
  }catch(e){ console.warn('area outline', e); }
  if(tok !== S.areaTok || !gj) return;
  const line = halo => ({pane: 'refPane', color: halo ? '#fff' : MAPC.ink, weight: halo ? 5 : 2.2, opacity: halo ? .85 : 1, fill: false, interactive: false});
  const h = L.geoJSON(gj, {style: () => line(true)}).addTo(g); L.geoJSON(gj, {style: () => line(false)}).addTo(g);
  S.areaBounds = h.getBounds();
  if(zoom) zoomArea();
}
function zoomArea(){ try{ if(S.areaBounds && S.areaBounds.isValid()) S.map.fitBounds(S.areaBounds.pad(.04)); }catch(e){} }
// drawing
function startDraw(){
  if(S.drawing){ finishDraw(); return; }
  S.drawing = {pts: [], g: L.layerGroup().addTo(S.map)};
  S.map.doubleClickZoom.disable(); S.map.getContainer().classList.add('drawing');
  $('draw-bar').classList.remove('hidden'); $('btn-draw').classList.add('on'); $('btn-draw').textContent = 'Finish the area'; sketch();
}
function sketch(){
  const d = S.drawing; if(!d) return; d.g.clearLayers();
  if(d.pts.length > 1) L.polyline(d.pts.concat(d.pts.length > 2 ? [d.pts[0]] : []), {color: MAPC.ink, weight: 2, dashArray: '5 4', interactive: false}).addTo(d.g);
  d.pts.forEach((p, i) => L.circleMarker(p, {radius: i ? 4 : 6, color: i ? MAPC.ink : '#fff', weight: 1.6, fillColor: i ? '#fff' : MAPC.ink, fillOpacity: 1, interactive: false}).addTo(d.g));
  const n = d.pts.length; $('draw-n').textContent = !n ? 'Click the first point' : n + ' point' + (n === 1 ? '' : 's') + (n >= 3 ? ' · double-click or click the first point to finish' : '');
}
function endDraw(){
  const d = S.drawing; if(!d) return; S.map.removeLayer(d.g); S.drawing = null;
  setTimeout(() => S.map.doubleClickZoom.enable(), 300); S.map.getContainer().classList.remove('drawing');
  $('draw-bar').classList.add('hidden'); $('btn-draw').classList.remove('on'); $('btn-draw').textContent = '⬠ Draw an area';
}
function finishDraw(){
  const d = S.drawing; if(!d) return;
  const pts = d.pts.filter((p, i) => i === 0 || S.map.distance(p, d.pts[i - 1]) > 1); endDraw();
  if(pts.length < 3){ toast('An area needs at least 3 points'); return; }
  const ring = pts.map(p => [+p.lng.toFixed(5), +p.lat.toFixed(5)]); ring.push(ring[0]);
  setArea({k: 'draw', name: pts.length + ' points', rings: [ring]});
}
// an uploaded boundary: GeoJSON (Polygon, MultiPolygon, features of them) or KML polygons, in longitude/latitude
async function loadBoundary(file){
  if(/\.kmz$/i.test(file.name)) throw new Error('KMZ files are zipped; save the boundary as KML (in Google Earth: Save Place As, .kml)');
  const txt = await file.text(); let rings = [];
  if(/\.kml$/i.test(file.name) || /^\s*</.test(txt)){
    const doc = new DOMParser().parseFromString(txt, 'text/xml');
    doc.querySelectorAll('Polygon coordinates').forEach(c => { const r = c.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(q => isFinite(q[0]) && isFinite(q[1])).map(q => [q[0], q[1]]); if(r.length >= 3) rings.push(r); });
  } else {
    const g = JSON.parse(txt), add = geom => { if(!geom) return;
      if(geom.type === 'Polygon') geom.coordinates.forEach(r => rings.push(r));
      else if(geom.type === 'MultiPolygon') geom.coordinates.forEach(pl => pl.forEach(r => rings.push(r)));
      else if(geom.type === 'GeometryCollection') (geom.geometries || []).forEach(add); };
    (g.type === 'FeatureCollection' ? (g.features || []).map(f => f.geometry) : g.type === 'Feature' ? [g.geometry] : [g]).forEach(add);
  }
  if(!rings.length) throw new Error('no polygons found in it');
  if(rings.some(r => r.some(q => Math.abs(q[0]) > 180 || Math.abs(q[1]) > 90))) throw new Error('its coordinates are not longitude/latitude (WGS 84)');
  rings = rings.map(r => r.map(q => [+(+q[0]).toFixed(5), +(+q[1]).toFixed(5)]));
  setArea({k: 'file', name: file.name, rings});
}

const LAYERS = [   // reference layers in the legend; state in S.f.lay
  {k: 'all', t: 'All public water systems', tip: 'Every system, not only those listed; click any of them for its page'},
  {k: 'areas', t: 'Service areas (OSE)', tip: 'The State Engineer\'s outlines of public water system service areas'},
  {k: 'wells', t: 'All wells with water levels', tip: 'Every well with water-level readings in the NM Unified Water Data API within 5 mi of a system'},
  {k: 'dm', t: 'Drought Monitor this week', tip: 'U.S. Drought Monitor, the current week'}
];   // county and HUC-8 outlines are switched on in Area & search
function setTiles(){
  const k0 = S.f.basemap || 'topo', k = k0 === 'light' && document.documentElement.dataset.theme === 'dark' ? 'dark' : k0;
  if(S.tileKey === k) return;
  if(S.tiles) S.map.removeLayer(S.tiles);
  S.tiles = L.tileLayer(BASEMAPS[k], {maxZoom: k === 'topo' || k === 'imagery' ? 19 : 16, attribution: 'Esri and contributors · NMED · NM OSE · NM Unified Water Data API · U.S. Drought Monitor'}).addTo(S.map); S.tileKey = k;
}
// triangles (wells with water-level readings) and diamonds (supply wells) drawn on the map's canvas like circle markers, so
// thousands stay fast; clicks use the circle's radius
L.Canvas.include({
  _swsShape(layer, pts){ if(!this._drawing || layer._empty()) return; const p = layer._point, ctx = this._ctx, r = Math.max(layer._radius, 1);
    ctx.beginPath(); pts.forEach(([x, y], k) => ctx[k ? 'lineTo' : 'moveTo'](p.x + x * r, p.y + y * r)); ctx.closePath(); this._fillStroke(ctx, layer); }
});
const TriMarker = L.CircleMarker.extend({_updatePath(){ this._renderer._swsShape(this, [[0, -1.15], [1, .62], [-1, .62]]); }});
const DiaMarker = L.CircleMarker.extend({_updatePath(){ this._renderer._swsShape(this, [[0, -1], [1, 0], [0, 1], [-1, 0]]); }});
function svgSym(shape, fill, stroke, sw){
  const st = `fill:${fill};stroke:${stroke};stroke-width:${sw}`;
  const g = shape === 'tri' ? `<path d="M7 1.5 L12.6 11.6 L1.4 11.6 Z" style="${st}"/>` : shape === 'dia' ? `<path d="M7 1 L13 7 L7 13 L1 7 Z" style="${st}"/>`
    : shape === 'ring' ? `<circle cx="7" cy="7" r="5" style="fill:none;stroke:#fff;stroke-width:4"/><circle cx="7" cy="7" r="5" style="${st}"/>`
    : shape === 'area' ? `<rect x="1" y="3" width="12" height="8" rx="1.5" style="${st}"/>` : shape === 'dash' ? `<circle cx="7" cy="7" r="5.5" style="${st};stroke-dasharray:2.2 1.8"/>`
    : `<circle cx="7" cy="7" r="5" style="${st}"/>`;
  return `<svg class="sym" viewBox="0 0 14 14" aria-hidden="true">${g}</svg>`;
}
function legendKey(){
  const r = S.f.radius, y = S.f.since, row = (sym, txt, cls) => `<div class="lg-row${cls ? ' ' + cls : ''}">${sym}<span>${txt}</span></div>`;
  return `<div class="lg-sec">Systems <small>circle size = people served</small></div>
    ${row(svgSym('circle', MAPC.own, MAPC.edge, 1), 'A supply well is measured')}
    ${row(svgSym('circle', MAPC.near, MAPC.edge, 1), `Only a nearby well (within ${r} mi) is measured`)}
    ${row(svgSym('circle', MAPC.gap, MAPC.edge, 1), `Nothing measured within ${r} mi`)}
    ${row(svgSym('circle', '#fff', MAPC.other, 1.3), 'Other system, not in the list', 'lg-other')}
    <div class="lg-note">Measured: a water-level reading in ${y} or later.</div>
    <div class="lg-selsec"><div class="lg-sec">Selected system</div>
    ${row(svgSym('dia', MAPC.own, '#fff', 1.4), 'Supply well with water levels')}
    ${row(svgSym('dia', '#fff', MAPC.ink, 1.6), 'Supply well or spring, no water levels')}
    ${row(svgSym('tri', MAPC.near, MAPC.edge, 1), 'Nearby well with water levels')}
    ${row(svgSym('ring', 'none', MAPC.ink, 2), 'Well in the chart')}
    ${row(svgSym('area', 'rgba(15,110,99,.1)', 'var(--accent)', 1.5), 'Service area (OSE)')}
    ${row(svgSym('dash', 'none', 'var(--muted)', 1.2), `${r} mi from the supply wells`)}
    <div class="lg-note">Click a diamond or triangle to chart it.</div></div>`;
}
function buildMap(){
  S.map = L.map('map', {preferCanvas: true}).setView([34.4, -106.1], 6); setTiles();
  S.map.createPane('refPane'); S.map.getPane('refPane').style.zIndex = 350;   // reference polygons under the markers
  S.layers.ref0 = L.layerGroup().addTo(S.map); S.layers.area = L.layerGroup().addTo(S.map); S.layers.wells = L.layerGroup().addTo(S.map);
  S.layers.sys = L.layerGroup().addTo(S.map); S.layers.focus = L.layerGroup().addTo(S.map); S.layers.ref = L.layerGroup().addTo(S.map);
  const lg = document.createElement('div'); lg.id = 'map-legend';
  if(store.get('swsLegendShut', $('map').offsetWidth < 620)) lg.classList.add('collapsed');   // folded by default on a narrow map
  lg.innerHTML = `<div class="lg-head" role="button" tabindex="0" aria-expanded="${!lg.classList.contains('collapsed')}"><span>Legend and layers</span><b>${lg.classList.contains('collapsed') ? '▸' : '▾'}</b></div>
    <div class="lg-body">
      <div id="lg-key"></div>
      <div class="lg-sec">Map layers</div>
      ${LAYERS.map(l => `<label title="${esc(l.tip)}"><input type="checkbox" data-lay="${l.k}"> ${l.t}${l.k === 'all' ? ' <small>(' + S.sys.length.toLocaleString() + ')</small>' : ''}<small id="lay-n-${l.k}"></small></label>${l.k === 'wells' ? '<div class="lg-sub" id="lg-wells-key"></div>' : ''}${l.k === 'dm' ? '<div class="dmkey" title="D0 abnormally dry to D4 exceptional drought">' + DM_COLORS.map(c => `<span style="background:${c}"></span>`).join('') + '</div>' : ''}`).join('')}
    </div>`;
  $('map').appendChild(lg);
  L.DomEvent.disableClickPropagation(lg); L.DomEvent.disableScrollPropagation(lg);
  const head = lg.querySelector('.lg-head'), toggle = () => { const shut = lg.classList.toggle('collapsed'); head.querySelector('b').textContent = shut ? '▸' : '▾'; head.setAttribute('aria-expanded', String(!shut)); store.set('swsLegendShut', shut); };
  head.addEventListener('click', toggle); head.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); } });
  document.querySelectorAll('input[data-lay]').forEach(inp => { inp.checked = !!S.f.lay[inp.dataset.lay]; inp.addEventListener('change', () => { S.f.lay[inp.dataset.lay] = inp.checked; saveFilters(); renderLayers(); renderMapSystems(); }); });
  lg.classList.toggle('all-on', !!S.f.lay.all);
  $('basemap').value = S.f.basemap || 'topo';
  $('basemap').addEventListener('change', e => { S.f.basemap = e.target.value; saveFilters(); setTiles(); });
  // the map follows its box (panel drags, enlarge, window size)
  let raf = null; new ResizeObserver(() => { if(raf) return; raf = requestAnimationFrame(() => { raf = null; S.map.invalidateSize({pan: false}); }); }).observe($('map'));
  renderLayers();
  // drawing an area: click points, double-click or click the first point to finish
  S.map.on('click', e => { const d = S.drawing; if(!d) return;
    if(d.pts.length >= 3 && S.map.latLngToContainerPoint(d.pts[0]).distanceTo(S.map.latLngToContainerPoint(e.latlng)) < 10){ finishDraw(); return; }
    d.pts.push(e.latlng); sketch(); });
  S.map.on('dblclick', () => { if(S.drawing) finishDraw(); });
}
const geoCache = new Map();
async function geo(url){ if(!geoCache.has(url)) geoCache.set(url, fetch(url).then(r => r.json())); return geoCache.get(url); }
async function renderLayers(){
  const g = S.layers.ref0, token = (S.layToken = (S.layToken || 0) + 1); g.clearLayers();
  $('map-legend').classList.toggle('all-on', !!S.f.lay.all);
  const ink = cssv('--ink-2'), muted = cssv('--muted'), accent = cssv('--accent');
  const set = (k, txt) => { const el = $('lay-n-' + k); if(el) el.textContent = txt ? ' ' + txt : ''; };
  if(S.f.lay.areas){ let n = 0; S.sys.forEach(s => (s.area || []).forEach(r => { n++; L.polygon(r.map(p => [p[1], p[0]]), {pane: 'refPane', color: accent, weight: 1, fillOpacity: .05, interactive: false}).addTo(g); })); set('areas', '(' + S.sys.filter(s => s.area).length + ')'); } else set('areas');
  if(S.f.lay.dm){ if(S.drought) S.drought.forEach(f => f.rings.length && L.polygon(f.rings.map(r => r.map(p => [p[1], p[0]])), {pane: 'refPane', stroke: false, fillColor: DM_COLORS[f.dm], fillOpacity: .32, interactive: false}).addTo(g)); set('dm', S.drought ? '(' + droughtDate() + ')' : '(loading…)'); } else set('dm');
  for(const [k, url, label, col] of [['counties', COUNTY_URL, 'NAME', ink], ['huc8', HUC8_URL, 'name', '#2f7fc1']]){
    if(!S.f.lay[k]){ set(k); continue; }
    set(k, '(loading…)');
    try{ const gj = await geo(url); if(token !== S.layToken) return;
      L.geoJSON(gj, {pane: 'refPane', style: {color: col, weight: 1.2, fill: false, opacity: .7}, interactive: false}).addTo(g);
      // labels as tooltips at polygon centres when zoomed in enough
      set(k, '');
    }catch(e){ set(k, '(not reachable)'); }
  }
  renderWellsLayer();
}
function renderWellsLayer(){
  const g = S.layers.wells; g.clearLayers();
  if(!S.f.lay.wells){ const el = $('lay-n-wells'); if(el) el.textContent = ''; return; }
  let n = 0;
  S.wl.forEach((r, i) => { const recent = lastYr(i) >= S.f.since; if(!recent && r[6] < 3) return; n += recent;
    const mk = new TriMarker([r[3], r[4]], recent ? {radius: 3.4, color: MAPC.edge, weight: .6, fillColor: MAPC.near, fillOpacity: .9} : {radius: 2.6, stroke: false, fillColor: MAPC.old, fillOpacity: .7});
    mk.bindTooltip(`<b>${esc(r[2])}</b> · ${esc(r[0])}<br>Water levels ${r[7].slice(0, 4)}–${r[8].slice(0, 4)}, ${r[6]} readings`); mk.addTo(g); });
  const el = $('lay-n-wells'); if(el) el.textContent = ` (${n.toLocaleString()} since ${S.f.since})`;
}
function renderMapSystems(){
  S.layers.sys.clearLayers();
  const key = $('lg-key'); if(key) key.innerHTML = legendKey();
  const wk = $('lg-wells-key'); if(wk) wk.innerHTML = `${svgSym('tri', MAPC.near, MAPC.edge, 1)}in ${S.f.since} or later ${svgSym('tri', MAPC.old, 'none', 0)}older`;
  const show = new Set(S.rows.map(s => s.id));
  // every other system as a quiet layer underneath, when switched on (and the selected one always)
  // the selected system is drawn as its supply wells (diamonds), not as a circle
  if(S.f.lay.all) S.sys.forEach(s => { if(show.has(s.id) || s.id === S.sel) return;
    const mk = L.circleMarker([s.lat, s.lon], {radius: 2.5 + Math.min(6, Math.sqrt(s.pop) / 14), color: S.sel === s.id ? MAPC.ink : MAPC.other, weight: S.sel === s.id ? 2.5 : 1.2, fillColor: '#fff', fillOpacity: .9});
    mk.bindTooltip(`<b>${esc(s.name)}</b><br>${fmt(s.pop)} people · ${s.size} ${TYPE_NAMES[s.type] || s.type} system`);
    mk.on('click', () => { if(!S.drawing) select(s.id); }); mk.addTo(S.layers.sys); });
  S.sys.forEach(s => { if(!show.has(s.id) || s.id === S.sel) return;
    const mk = L.circleMarker([s.lat, s.lon], {radius: 3 + Math.min(7, Math.sqrt(s.pop) / 8), color: S.sel === s.id ? MAPC.ink : MAPC.edge, weight: S.sel === s.id ? 2.5 : 1, fillColor: MAPC[s._mon], fillOpacity: .95});
    mk.bindTooltip(`<b>${esc(s.name)}</b><br>${fmt(s.pop)} people · ${s._mon === 'own' ? 'water levels measured in a supply well' : s._mon === 'near' ? 'no supply well measured; nearest other well ' + dist(s._nearest[1]) : 'no well measured within ' + S.f.radius + ' mi'}`);
    mk.on('click', () => { if(!S.drawing) select(s.id); }); mk.addTo(S.layers.sys); });
}

// ---- layout: the left drawer chooses, the right drawer shows; both resize and hide (sizes remembered; double-click a handle to reset)
const SYS_TABS = ['overview', 'levels', 'drought', 'pumping'];
function setupLayout(){
  const side = $('side'), panel = $('panel');
  const sideMax = () => Math.max(280, Math.min(620, window.innerWidth * .4));
  const panelMax = () => Math.max(380, window.innerWidth - (document.body.classList.contains('side-shut') ? 0 : side.offsetWidth) - 240);
  const clampW = () => { if(side.style.width) side.style.width = Math.max(260, Math.min(sideMax(), side.offsetWidth)) + 'px'; if(panel.style.width) panel.style.width = Math.max(380, Math.min(panelMax(), panel.offsetWidth)) + 'px'; };
  const sw = store.get('swsSideW', null), pw = store.get('swsPanelW', null);
  if(sw) side.style.width = sw + 'px'; if(pw) panel.style.width = pw + 'px'; clampW();
  const drag = (handle, start, move, end) => {
    let on = false, x0 = 0, v0 = 0;
    handle.addEventListener('pointerdown', e => { on = true; x0 = e.clientX; v0 = start(); handle.classList.add('on'); document.body.classList.add('dragging'); document.body.style.cursor = 'col-resize'; handle.setPointerCapture(e.pointerId); e.preventDefault(); });
    handle.addEventListener('pointermove', e => { if(on) move(v0, e.clientX - x0); });
    const stop = () => { if(!on) return; on = false; handle.classList.remove('on'); document.body.classList.remove('dragging'); document.body.style.cursor = ''; end(); resizeCharts(); };
    handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop);
  };
  drag($('side-resize'), () => side.offsetWidth, (v, dx) => { side.style.width = Math.max(260, Math.min(sideMax(), v + dx)) + 'px'; }, () => store.set('swsSideW', side.offsetWidth));
  $('side-resize').addEventListener('dblclick', () => { side.style.width = ''; store.set('swsSideW', null); resizeCharts(); });
  drag($('panel-resize'), () => panel.offsetWidth, (v, dx) => { panel.style.width = Math.max(380, Math.min(panelMax(), v - dx)) + 'px'; }, () => store.set('swsPanelW', panel.offsetWidth));
  $('panel-resize').addEventListener('dblclick', () => { panel.style.width = ''; store.set('swsPanelW', null); resizeCharts(); });
  $('side-hide').addEventListener('click', () => shut('side', true)); $('side-show').addEventListener('click', () => shut('side', false));
  $('panel-hide').addEventListener('click', () => shut('panel', true)); $('panel-show').addEventListener('click', () => shut('panel', false));
  if(store.get('swsSideShut', false)) shut('side', true); if(store.get('swsPanelShut', false)) shut('panel', true);
  document.querySelectorAll('#side .dtab').forEach(b => b.addEventListener('click', () => sideTab(b.dataset.pane)));
  document.querySelectorAll('#panel-tabs .dtab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.pane)));
  sideTab(store.get('swsSideTab', 'area'));
  let rt = null; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { clampW(); resizeCharts(); }, 120); });
}
function shut(which, on){
  document.body.classList.toggle(which + '-shut', on); $(which + '-show').classList.toggle('hidden', !on);
  store.set(which === 'side' ? 'swsSideShut' : 'swsPanelShut', on); if(!on) requestAnimationFrame(resizeCharts);
}
function sideTab(k){
  if(k !== 'filters') k = 'area';
  document.querySelectorAll('#side .dtab').forEach(b => { b.classList.toggle('active', b.dataset.pane === k); b.setAttribute('aria-selected', String(b.dataset.pane === k)); });
  document.querySelectorAll('#side .dpane').forEach(p => { p.hidden = p.dataset.pane !== k; }); store.set('swsSideTab', k);
}
function setTab(k){
  if(k !== 'list' && !SYS_TABS.includes(k)) k = 'list';
  S.tab = k; if(k !== 'list') store.set('swsTab', k);
  document.querySelectorAll('#panel-tabs .dtab').forEach(b => { b.classList.toggle('active', b.dataset.pane === k); b.setAttribute('aria-selected', String(b.dataset.pane === k)); });
  document.querySelectorAll('#panel-body .dpane').forEach(p => { p.hidden = p.dataset.pane !== k; });
  if(document.body.classList.contains('panel-shut')) shut('panel', false);
  requestAnimationFrame(resizeCharts);
  if(k === 'list'){ const tr = document.querySelector('#list tr.cur'); if(tr) tr.scrollIntoView({block: 'nearest'}); }
}
function resizeCharts(){ Object.values(Chart.instances || {}).forEach(c => { try{ c.resize(); }catch(e){} }); }

// ---- readings of one water-level well (live) -----------------------------------------------------------------------------------
// one request per well, shared by the system page and the list's status column; a failure is not kept, so it can be tried again
function readingsOf(i){
  if(!S.readingsP.has(i)){ const p = loadReadings(i); S.readingsP.set(i, p); p.catch(() => S.readingsP.delete(i)); }
  return S.readingsP.get(i);
}
async function loadReadings(i){
  const w = WL(i), out = [];
  for(let off = 0; off < 200000; off += 10000){
    const p = new URLSearchParams({f: 'json', source: w.source, id: w.id, limit: 10000, offset: off, skipGeometry: 'true', properties: 'date_measured,parameter_value,qualifier,approval_status_normalized'});
    const j = await (await fetchT(`${API}/nm_waterlevels_timeseries/items?${p}`)).json();
    (j.features || []).forEach(f => { const q = f.properties, v = +q.parameter_value, d = String(q.date_measured || '').slice(0, 10); if(isFinite(v) && /^\d{4}-\d\d-\d\d$/.test(d)) out.push({d, v, q: q.qualifier || '', a: q.approval_status_normalized || ''}); });
    if((j.features || []).length < 10000) break;
  }
  out.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  markPumped(out); return out;
}
// pumping-affected readings: a pumping / affected qualifier, or more than PUMP_FT ft (and 4 robust SDs) below the median of the
// well's winter readings (Nov-Mar) in the five years around it
function markPumped(rs){
  const win = new Map();
  rs.forEach(r => { r.y = +r.d.slice(0, 4); r.m = +r.d.slice(5, 7); r.flagQ = /pump|affect|foreign|recent|obstruct|nearby|inject|flowing|dry|invalid|equip|cascad/i.test(r.q) && !/not affected/i.test(r.q);
    if(r.m >= 11 || r.m <= 3){ const Y = r.m >= 11 ? r.y + 1 : r.y; if(!win.has(Y)) win.set(Y, []); win.get(Y).push(r.v); } });
  const st = new Map();
  rs.forEach(r => {
    let s = st.get(r.y);
    if(s === undefined){ const pool = []; for(let k = r.y - 2; k <= r.y + 2; k++) (win.get(k) || []).forEach(v => pool.push(v));
      if(pool.length >= 3){ const med = median(pool); s = {med, sd: 1.4826 * median(pool.map(v => Math.abs(v - med)))}; } else s = null; st.set(r.y, s); }
    r.flagP = !!(s && r.v - s.med > Math.max(PUMP_FT, 4 * s.sd));
  });
}
function monthly(rs, dropPumped){
  const by = new Map();
  rs.forEach(r => { if(dropPumped && (r.flagQ || r.flagP)) return; const k = r.y * 12 + r.m - 1; let c = by.get(k); if(!c){ c = {y: r.y, m: r.m, sum: 0, n: 0, last: r.d}; by.set(k, c); } c.sum += r.v; c.n++; if(r.d > c.last) c.last = r.d; });
  return [...by.values()].sort((a, b) => a.y - b.y || a.m - b.m).map(c => ({y: c.y, m: c.m, t: c.y + (c.m - 0.5) / 12, v: c.sum / c.n, n: c.n, last: c.last}));
}
function trend10(series){
  if(!series.length) return null;
  const t1 = series[series.length - 1].t, pts = series.filter(p => p.t >= t1 - 10);
  if(pts.length < 5 || t1 - pts[0].t < 3) return null;
  const use = pts.length > 240 ? pts.filter((p, i) => i % Math.ceil(pts.length / 240) === 0) : pts;
  const sl = theilSen(use.map(p => p.t), use.map(p => p.v));
  return isFinite(sl) ? {slope: sl, from: pts[0].y, to: pts[pts.length - 1].y} : null;
}

// ---- status (a pure function: series of monthly values, triggers, intake depth) ------------------------------------------------
// baseline: the well's readings over the baseline years, by time of year (the month and its neighbours) when at least 9 of the 12
// calendar months have MIN_BASE readings in that window, else the whole record (wells measured once or twice a year)
function baseline(series, from, to){
  const pts = series.filter(p => (from == null || p.y >= from) && (to == null || p.y <= to));
  const near = (p, m) => { const d = Math.abs(p.m - m); return d <= 1 || d === 11; }, win = [];
  for(let m = 1; m <= 12; m++) win[m] = Float64Array.from(pts.filter(p => near(p, m)).map(p => p.v)).sort();
  const seasonal = win.slice(1).filter(v => v.length >= MIN_BASE).length >= 9, all = Float64Array.from(pts.map(p => p.v)).sort();
  return {seasonal, forMonth: m => seasonal && win[m].length >= MIN_BASE ? win[m] : all};
}
function status(series, trig, intakeFt, now){
  trig = Object.assign({}, TRIG_DEFAULT, trig || {}); now = now || new Date();
  if(!series || !series.length) return {level: 'none'};
  const last = series[series.length - 1], B = baseline(series.slice(0, -1), trig.baseFrom, trig.baseTo), v = B.forMonth(last.m);
  const out = {last, seasonal: B.seasonal, nBase: v.length, parts: []};
  if(v.length >= MIN_BASE){
    const pW = pct(v, trig.pWatch / 100), pX = pct(v, trig.pWarn / 100), deepest = v[v.length - 1];
    out.rank = v.filter(x => x < last.v).length / v.length * 100;
    out.parts.push(last.v > deepest ? 'emergency' : last.v > pX ? 'warning' : last.v > pW ? 'watch' : 'normal');
  }
  if(intakeFt != null && isFinite(intakeFt) && intakeFt > 0){
    const above = intakeFt - last.v; out.above = above; out.intake = intakeFt;
    out.parts.push(above < trig.ftEmerg ? 'emergency' : above < trig.ftWarn ? 'warning' : above < trig.ftWatch ? 'watch' : 'normal');
  }
  out.level = out.parts.length ? LEVELS[Math.max(...out.parts.map(p => LEVELS.indexOf(p)))] : 'none';
  out.ageMonths = (now.getFullYear() * 12 + now.getMonth()) - (last.y * 12 + last.m - 1);
  if(out.ageMonths > STALE_MONTHS){ out.stale = true; out.levelThen = out.level; out.level = 'none'; }
  return out;
}
const trigOf = id => Object.assign({}, TRIG_DEFAULT, (store.get('swsTrig', {}))[id] || {});
function setTrig(id, patch){ const all = store.get('swsTrig', {}); all[id] = Object.assign({}, all[id] || {}, patch); store.set('swsTrig', all); S.lvl.delete(id); }
function intakeOf(sys, w){ const v = store.get('swsIntake', {})[srcKey(sys, w)]; return v == null ? null : +v; }
function setIntake(sys, w, v){ const all = store.get('swsIntake', {}), k = srcKey(sys, w); if(v === '' || v == null || !isFinite(+v)) delete all[k]; else all[k] = +v; store.set('swsIntake', all); S.lvl.delete(sys.id); }

// ---- one system's page -------------------------------------------------------------------------------------------------------------
function refList(sys){
  const radM = S.f.radius * 1609.344;
  return sys.own.map(o => ({i: o[0], d: o[1], own: true, how: o[2]})).concat(sys.near.filter(o => o[1] <= Math.max(radM, 1609.344) && S.wl[o[0]][6] >= 3).slice(0, 12).map(o => ({i: o[0], d: o[1], own: false})));
}
function refDefault(sys){ const L = refList(sys), since = S.f.since; return (L.find(r => r.own && lastYr(r.i) >= since) || L.find(r => r.own) || L.find(r => lastYr(r.i) >= since) || L[0] || {}).i; }
function howTag(o){
  if(!o) return '';
  if(o.how === '5 m') return `<span class="how loc" title="OSE record within 5 m of NMED's location">within 5 m</span>`;
  if(o.how === 'owner and depth') return `<span class="how od" title="OSE record ${fmt(o.m)} m from NMED's location; the owner names the system and the well depth agrees">owner + depth, ${fmt(o.m)} m</span>`;
  if(o.how === 'accepted') return `<span class="how you" title="Accepted by you">accepted, ${fmt(o.m)} m</span>`;
  return '';
}
const screens = o => o && o.ptop ? `screen ${fmt(o.ptop)}${o.pbot ? '–' + fmt(o.pbot) : ''} ft` : '';
function lastPump(o){
  const R = pumpRows(o); if(!R.length) return ''; const p = R.filter(r => r.y !== S.partialYr), l = p[p.length - 1] || R[R.length - 1], n = (o.anom || []).length;
  return `${fmt(l.cln, l.cln < 10 ? 2 : 1)} AF in ${l.y}${n ? ` <span class="pflag" title="${n} flagged meter reading${n === 1 ? '' : 's'}: see the Pumping tab">⚠ ${n}</span>` : ''}`;
}
const AVAIL = {P: 'permanent', S: 'seasonal', E: 'emergency', I: 'interim', O: 'other', U: 'unknown'};

function select(id, opts){
  if(!S.byId.has(id)) return; opts = opts || {};
  S.sel = id; S.ref = null; store.set('swsSel', id);
  try{ history.replaceState(null, '', viewHash()); }catch(e){}   // a link to this view
  document.querySelectorAll('#list tr.cur').forEach(tr => tr.classList.remove('cur'));
  const tr = document.querySelector(`#list tr[data-id="${CSS.escape(id)}"]`); if(tr){ tr.classList.add('cur'); tr.scrollIntoView({block: 'nearest'}); }
  document.querySelectorAll('#panel-tabs .dtab.sys').forEach(b => b.classList.remove('dis'));
  renderMapSystems(); renderDetail();
  SYS_TABS.forEach(k => { $('pane-' + k).scrollTop = 0; });
  if(!opts.stay && (!S.tab || S.tab === 'list')) setTab(store.get('swsTab', 'overview'));
}
function destroyCharts(){
  ['lv-canvas', 'pr-canvas', 'cmp-canvas', 'k-canvas', 'dm-canvas'].forEach(id => { const c = Chart.getChart(id); if(c) c.destroy(); });
  if(S.lvChart){ S.lvChart.destroy(); S.lvChart = null; } if(S.pumpChart){ S.pumpChart.destroy(); S.pumpChart = null; }
}
function clearSel(){
  S.sel = null; S.ref = null; S.fitFor = null; store.set('swsSel', null); try{ history.replaceState(null, '', viewHash()); }catch(e){}
  destroyCharts(); S.layers.focus.clearLayers(); S.layers.ref.clearLayers();
  const lg = $('map-legend'); if(lg) lg.classList.remove('has-sel');
  document.querySelectorAll('#list tr.cur').forEach(tr => tr.classList.remove('cur'));
  renderNoSel(); renderMapSystems(); setTab('list');
}
function renderNoSel(){
  $('panel-head').innerHTML = '<div class="none"><b>No system selected.</b> Pick one in the list or on the map; its overview, water levels, precipitation and pumping open in the tabs below.</div>';
  SYS_TABS.forEach(k => { $('pane-' + k).innerHTML = '<div class="empty"><b>Choose a system</b> in the Systems tab or on the map.</div>'; });
  document.querySelectorAll('#panel-tabs .dtab.sys').forEach(b => b.classList.add('dis'));
}
function renderDetail(){
  const el = $('panel'), sys = S.byId.get(S.sel); if(!sys) return;
  S.view = null; destroyCharts();
  if(S.ref == null || !refList(sys).some(r => r.i === S.ref)) S.ref = refDefault(sys);
  const trig = trigOf(sys.id), open = S.openCands || (S.openCands = new Set());
  const rows = sys.wells.map((w, wi) => {
    const o = w._ose, key = srcKey(sys, w), ch = choices()[key], cands = (w.cand || []).filter(c => !o || c.pod !== o.pod), intake = intakeOf(sys, w);
    let h = `<tr><td><b>${esc(w.name || 'Supply well')}</b><small>${esc(w.fid)}${w.water === 'SW' ? ' · surface water' : ''}${w.avail ? ' · ' + esc(AVAIL[w.avail] || w.avail) : ''}</small></td>
      <td><span class="m">${w.depth ? fmt(w.depth) + ' ft' : '–'}</span><small>${w.swl ? 'static ' + fmt(w.swl) + ' ft' + (w.swl_date ? ' (' + w.swl_date.slice(0, 4) + ')' : '') : ''}</small></td>
      <td>${o ? `<b class="m">${esc(o.pod)}</b> ${howTag(o)}<small>${esc([o.use, o.depth ? fmt(o.depth) + ' ft deep' : '', screens(o), o.plss ? 'located by PLSS section' : '', o.year ? 'drilled ' + o.year : ''].filter(Boolean).join(' · '))}</small>`
        : `<span style="color:var(--muted)">${ch && ch.pod === null ? 'rejected by you' : 'no record matched'}</span>`}
        ${cands.length ? `<div class="noprint"><button class="linkbtn" data-cands="${wi}">${open.has(key) ? 'Hide' : 'Show'} ${cands.length} unconfirmed record${cands.length === 1 ? '' : 's'} nearby</button></div>` : ''}
        ${o && o.how !== 'accepted' ? `<div class="noprint"><button class="linkbtn" data-reject="${wi}" title="This OSE record is not this supply well">Not this well</button></div>` : ''}
        ${ch ? `<div class="noprint"><button class="linkbtn" data-undo="${wi}">Undo my choice</button></div>` : ''}</td>
      <td class="m">${o && o.pump ? lastPump(o) : (o && o.metered ? '<span style="color:var(--muted)">metered, no readings</span>' : '–')}</td>
      <td>${w._own.length ? w._own.map(i => `<button class="linkbtn" data-ref="${i}" title="Show its readings in the chart">${esc(WL(i).name)}</button>`).join(', ') : '<span style="color:var(--muted)">no</span>'}</td>
      <td class="noprint"><input type="number" data-intake="${wi}" aria-label="Pump intake depth for ${esc(w.name || 'supply well')}, ft" value="${intake == null ? '' : intake}" placeholder="ft" title="Pump intake depth, ft below land surface, from the operator. Left blank, nothing is guessed: the bottom of the screen (or of the well) is used instead and labelled as such."></td></tr>`;
    if(open.has(key)) cands.forEach(c => { h += `<tr class="cand"><td colspan="2">${fmt(c.m)} m away${c.owner_match ? ' · <b>owner matches</b>' : ''}${c.depth_match ? ' · <b>depth matches</b>' : ''}</td>
        <td><span class="m">${esc(c.pod)}</span> <small>${esc([c.owner, c.use, c.depth ? fmt(c.depth) + ' ft deep' : '', screens(c), c.plss ? 'PLSS-located' : ''].filter(Boolean).join(' · '))}</small></td>
        <td class="m">${c.pump ? lastPump(c) : '–'}</td><td colspan="2" class="noprint"><button class="btn mini" data-accept="${wi}" data-pod="${esc(c.pod)}">This is the well</button></td></tr>`; });
    return h;
  }).join('');
  const refs = refList(sys);
  const refOpts = refs.map(r => { const w = WL(r.i); return `<option value="${r.i}" ${r.i === S.ref ? 'selected' : ''}>${esc(w.name)} · ${r.own ? 'supply well' : 'nearby, ' + dist(r.d)} · ${w.first.slice(0, 4)}–${w.last.slice(0, 4)}${w.depth ? ' · ' + fmt(w.depth) + ' ft deep' : ''}</option>`; }).join('');
  const refNow = refs.find(r => r.i === S.ref), wNow = refNow ? WL(refNow.i) : null;
  const pumpYrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b);
  const dmTxt = sys._dm == null ? (S.droughtErr ? 'not reachable' : 'loading…') : sys._dm < 0 ? 'none this week' : 'D' + sys._dm + ' ' + DM_NAMES[sys._dm];
  $('panel-head').innerHTML = `<div class="ph"><div><h2>${esc(sys.name)}</h2><div class="sub">${esc(sys.id)} · ${esc([sys.city, sys.county + ' County'].filter(Boolean).join(', '))}${sys.office ? ' · NMED ' + esc(sys.office) : ''}${sys.type !== 'C' ? ' · ' + esc(TYPE_NAMES[sys.type] || sys.type) + ' system' : ''}${TM.has(sys.id) ? ' · Thornburg Monitoring' : ''}${cands().has(sys.id) ? ' · candidate' : ''}</div></div>
      <div class="spacer"></div><div class="acts noprint"><button class="btn small ${cands().has(sys.id) ? 'on' : ''}" id="btn-cand" title="Mark this system for the project's shortlist of candidate systems (kept in this browser)">${cands().has(sys.id) ? '★ Candidate' : '☆ Add to candidates'}</button>
        <button class="btn small" id="btn-print" title="A printable summary of every tab (or save it as a PDF from the print dialog); it doubles as a data review for the operator">Print summary</button>
        <button class="btn small" id="btn-unsel" title="Close this system and go back to the list" aria-label="Close this system">✕</button></div></div>`;
  $('pane-overview').innerHTML = `
  <div class="card">
    <div class="facts">
      <div class="fact"><div class="v">${fmt(sys.pop)}</div><div class="l">people served · ${sys.size} system${sys.mdw ? ' · mutual domestic' : ''}</div></div>
      <div class="fact"><div class="v">${sys.wells.length}</div><div class="l">supply wells and springs (NMED) · ${sys._nOse} matched to an OSE well record · ${sys._nPump} metered</div></div>
      <div class="fact"><div class="v">${sys.store_gal ? fmt(sys.store_gal) : '–'}</div><div class="l">gallons of storage (NMED)</div></div>
      <div class="fact"><div class="v">${sys._pumpAf == null ? '–' : (sys._pumpFlags.length ? '<span class="pflag">⚠</span> ' : '') + fmt(sys._pumpAf, 1) + ' AF'}</div><div class="l">${sys._pumpAf == null ? 'no metered pumping found' : 'pumped in ' + sys._pumpLast + (sys._gpcd ? ' · ' + fmt(sys._gpcd) + ' gal/person/day' : '') + (sys._nPump < sys.wells.length ? ' (metered wells only)' : '') + (sys._pumpFlags.length ? '<br>Check: ' + esc(sys._pumpFlags.join('; ')) + ' (Pumping tab)' : '')}</div></div>
      <div class="fact"><div class="v">${dmChip(sys._dm)}</div><div class="l">Drought Monitor: ${esc(dmTxt)}${droughtDate() ? ' (map of ' + droughtDate() + ')' : ''}</div></div>
      <div class="fact"><div class="v"><span class="tag ${sys._mon}">${sys._mon === 'near' ? dist(sys._nearest[1]) : MON_WORD[sys._mon]}</span></div><div class="l">monitoring: ${sys._mon === 'own' ? 'water levels are measured in one of its supply wells' : sys._mon === 'near' ? 'no supply well measured; nearest other well measured in or after ' + S.f.since : 'no well within ' + S.f.radius + ' mi measured in or after ' + S.f.since}</div></div>
    </div>
  </div>
  <div class="card">
    <h3>Supply wells and springs<span class="spacer"></span><span class="note noprint">OSE records are matched within ${D.rules.match_m} m, or within ${D.rules.confirm_m} m when the owner names the system and the depth agrees</span></h3>
    <div style="overflow-x:auto"><table class="wells"><thead><tr><th>Supply well (NMED)</th><th>Depth</th><th>OSE well record</th><th>Metered pumping</th><th title="A well with water-level readings at this supply well">Water levels measured</th><th class="noprint">Pump intake</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint noprint">Choices you make here (accepting a nearby record, rejecting a match, intake depths, triggers) are kept in this browser; <b>Well matches (CSV)</b> lists the matches for every system listed.</p>
  </div>
`;
  $('pane-levels').innerHTML = `
  <div class="card">
    <h3>Water levels and drought triggers<span class="spacer"></span><button class="btn mini noprint" data-png="lv-canvas" title="Save the chart as an image">PNG</button></h3>
    ${refs.length ? `<div class="refpick noprint"><label for="lv-ref">Well to chart</label><select id="lv-ref">${refOpts}</select>
      ${wNow ? `<span class="ref-info"><span class="tag ${refNow.own ? 'own' : 'near'}">${refNow.own ? 'supply well' : 'nearby'}</span> ${esc(wNow.source)} · ${refNow.own ? esc(refNow.how) : dist(refNow.d) + ' away'} · ${fmt(wNow.n)} readings</span>` : ''}</div>` : ''}
    <div class="tools noprint">
      <label>Show <select id="lv-years"><option value="10">10 years</option><option value="20">20 years</option><option value="40">40 years</option><option value="0">whole record</option></select></label>
      <label title="Years whose readings set the normal range (blank: the whole record)">Baseline <input type="number" id="lv-bfrom" placeholder="from" value="${trig.baseFrom ?? ''}"> – <input type="number" id="lv-bto" placeholder="to" value="${trig.baseTo ?? ''}"></label>
      ${USDM ? `<label title="Shade the weeks when the Drought Monitor puts at least half of the chosen area (below) in moderate drought (D1) or worse"><input type="checkbox" id="lv-shade" ${store.get('swsShade', true) ? 'checked' : ''}> Shade drought weeks</label>` : ''}
      <label title="Readings qualified as pumping or affected, and readings far below the well's usual winter level, are left out"><input type="checkbox" id="lv-drop" ${trig.dropPumped ? 'checked' : ''}> Leave out pumped readings</label>
      <span class="spacer"></span><button class="btn mini" id="lv-csv">Readings and status (CSV)</button>
    </div>
    <div class="chartbox"><canvas id="lv-canvas"></canvas><div class="chart-empty" id="lv-empty" hidden></div></div>
    <div class="status-row"><div id="lv-status"></div><div class="trig" id="lv-trig"></div></div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <p>Each point is the mean of one month's readings at the chosen well, in feet below land surface (deeper is lower on the chart). Readings come live from the NM Unified Water Data API.</p>
      <ul><li>The green band is the middle of the well's own history for that time of year (or for the whole record, for wells measured once or twice a year); the dashed lines are the watch, warning and emergency levels. The latest reading is not part of its own baseline.</li>
      <li>A nearby well shows the aquifer around the system, not the supply well itself. A supply well often reads deeper while it pumps; such readings are left out unless you turn that off.</li>
      <li>Triggers here are planning values to agree with the operator, not regulatory limits.</li></ul>
    </details>
  </div>
`;
  $('pane-drought').innerHTML = `
  <div class="card" id="card-precip">
    <h3>Precipitation and the drought indicator<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="pr-canvas" title="Save the precipitation chart">Precipitation PNG</button> <button class="btn mini" data-png="cmp-canvas" title="Save the comparison chart" id="cmp-png">Comparison PNG</button> <button class="btn mini" id="pr-csv">Precipitation and comparison (CSV)</button></span></h3>
    <div class="tools noprint">
      <label title="Calendar years, or water years (October to September)"><select id="pr-year"><option value="cy">Calendar years</option><option value="wy">Water years (Oct–Sep)</option></select></label>
      <label title="Number of years of precipitation compared with the water level">Precipitation period <select id="pr-k"><option value="best">best match</option>${Array.from({length: 15}, (_, i) => `<option value="${i + 1}">${i + 1} yr</option>`).join('')}</select></label>
      <label title="Remove the water level's long-term straight-line trend (often pumping) before comparing"><input type="checkbox" id="pr-detrend" ${store.get('swsDetrend', true) ? 'checked' : ''}> Remove long-term trend</label>
    </div>
    <div class="find" id="pr-find">Loading PRISM precipitation…</div>
    <div class="subh">Yearly precipitation at the system (PRISM, 4 km)</div>
    <div class="chartbox short"><canvas id="pr-canvas"></canvas></div>
    <div class="grid2" id="cmp-wrap">
      <div><div class="subh">Water level against precipitation (standardized)</div><div class="chartbox short"><canvas id="cmp-canvas"></canvas><div class="chart-empty" id="cmp-empty" hidden></div></div></div>
      <div><div class="subh">How long a period of precipitation matters</div><div class="chartbox short"><canvas id="k-canvas"></canvas></div></div>
    </div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <p>Method from the Drought vs Groundwater Level Dashboard. Precipitation is PRISM's 4 km monthly grid (PRISM Group, Oregon State University), read live through RCC-ACIS at the middle of the system's supply wells, summed to whole calendar or water years.</p>
      <ul><li>The comparison uses the chosen well's yearly median depth to water (pumped readings left out as above), turned into a standardized groundwater index: with the long-term trend removed if asked, values are ranked and given normal scores. Precipitation summed over the last <i>k</i> years is standardized the same way (a standardized precipitation index).</li>
      <li>"How long a period matters" is the correlation for each <i>k</i> from 1 to 15 years; the best <i>k</i> is how much of the past this well remembers. A high correlation means the well responds to drought; a low one means pumping, a deep or distant source, or too few years dominate.</li>
      <li>The drought indicator is the current <i>k</i>-year precipitation against every <i>k</i>-year period since 1895. It can warn before the water level falls.</li>
      <li>Needs at least 10 years with both a water level and precipitation. Wells measured irregularly give noisy yearly values; correlations from fewer than 20 years are uncertain.</li></ul>
    </details>
  </div>
`;
  if(USDM) $('pane-drought').insertAdjacentHTML('beforeend', `
  <div class="card" id="card-usdm">
    <h3>U.S. Drought Monitor, since 2000<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="dm-canvas" title="Save the chart">PNG</button> <button class="btn mini" id="dm-csv">Weekly figures (CSV)</button></span></h3>
    <div class="tools noprint"><label>Area <select id="dm-area"></select></label></div>
    <div class="find" id="dm-find"></div>
    <div class="chartbox short"><canvas id="dm-canvas"></canvas></div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <p>Share of the area in each category every week since 2000 (D0 abnormally dry to D4 exceptional drought; each band includes the worse ones). County and state figures are the Drought Monitor's own; HUC-10 figures were computed from its weekly maps for the Drought vs Groundwater Level Dashboard (about 450 m grid, the New Mexico part of each HUC-10). The figures are stored with this tool; the current week on the map and in the list is fetched live.</p>
      <ul><li>Counties match local hazard-mitigation plans; the HUC-10 is closer to the system's own watershed.</li>
      <li>The Drought Monitor blends precipitation, soil moisture, streamflow and impacts; it is not a groundwater measure. Deep aquifers can lag it by years, which the precipitation comparison above helps to judge.</li></ul>
      <p>The U.S. Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the United States Department of Agriculture, and the National Oceanic and Atmospheric Administration.</p>
    </details>
  </div>
`);
  $('pane-pumping').innerHTML = `
  <div class="card">
    <h3>Metered pumping (OSE)<span class="spacer"></span>${sys._pumpYrs.size ? '<button class="btn mini noprint" data-png="pump-canvas" title="Save the chart">PNG</button> <button class="btn mini noprint" id="pump-csv">Pumping (CSV)</button>' : ''}</h3>
    ${pumpYrs.length ? `<div class="chartbox short"><canvas id="pump-canvas"></canvas></div>
      <p class="hint">Diversion-meter totals by OSE accounting year from the State Engineer's NMWRRS reports, for the ${sys._nPump} of ${sys.wells.length} supply wells whose matched OSE record has meter readings, with the meter readings the OSE Meter Harvester flags as bad left out (see the checks below)${S.partialYr && pumpYrs.includes(S.partialYr) ? `; ${S.partialYr} is a partial year` : ''}. ⚠ marks years with flagged readings. Gallons per person per day uses NMED's population served. Change: ${esc(sys._pumpChg == null ? sys._pumpChgWhy || 'too few years' : (sys._pumpChg > 0 ? '+' : '') + fmt(sys._pumpChg) + '%, ' + sys._pumpChgWhy)}.</p>`
      : `<p class="hint" style="margin:0">No metered pumping was found for this system's matched OSE records.${sys._nOse < sys.wells.length ? ' Some supply wells have no matched OSE record; accepting the right one in the Overview tab adds its meter readings.' : ''}</p>`}
  </div>
  ${pumpYrs.length ? pumpChecksHtml(sys) : ''}
  <div id="print-foot">Printed ${today} from the NM Small Water Systems Drought Tool. Sources: NMED Drinking Water Bureau sources; NM Office of the State Engineer Waters-to-Wells records and NMWRRS meter reports; NM Unified Water Data API water levels; U.S. Drought Monitor (NDMC, USDA, NOAA). Triggers are screening values set for planning, not regulatory limits.</div>`;
  if($('lv-ref')) $('lv-ref').addEventListener('change', e => { S.ref = +e.target.value; renderDetail(); });
  $('lv-years').value = String(trig.years);
  $('lv-years').addEventListener('change', e => { setTrig(sys.id, {years: +e.target.value}); renderLevels(); });
  const setBase = () => { const a = $('lv-bfrom').value, b = $('lv-bto').value; setTrig(sys.id, {baseFrom: a === '' ? null : +a, baseTo: b === '' ? null : +b}); renderLevels(); };
  $('lv-bfrom').addEventListener('change', setBase); $('lv-bto').addEventListener('change', setBase);
  $('lv-drop').addEventListener('change', e => { setTrig(sys.id, {dropPumped: e.target.checked}); renderLevels(); });
  $('lv-csv').addEventListener('click', levelsCsv);
  $('pr-year').value = store.get('swsWY', 'cy'); $('pr-year').addEventListener('change', e => { store.set('swsWY', e.target.value); renderPrecip(); });
  $('pr-k').value = store.get('swsK', 'best'); $('pr-k').addEventListener('change', e => { store.set('swsK', e.target.value); renderPrecip(); });
  $('pr-detrend').addEventListener('change', e => { store.set('swsDetrend', e.target.checked); renderPrecip(); });
  $('pr-csv').addEventListener('click', precipCsv);
  if(USDM){ $('dm-csv').addEventListener('click', usdmCsv); $('lv-shade').addEventListener('change', e => { store.set('swsShade', e.target.checked); renderLevels(); }); setupUsdmArea(sys); }
  if($('pump-csv')) $('pump-csv').addEventListener('click', () => pumpCsv(sys));
  if($('pump-qc-csv')) $('pump-qc-csv').addEventListener('click', () => downloadCsv(`pumping_checks_${sys.id}.csv`, pumpQcCsv([sys])));
  el.querySelectorAll('[data-png]').forEach(b => b.addEventListener('click', () => savePng(b.dataset.png, sys)));
  $('btn-print').addEventListener('click', doPrint);
  $('btn-cand').addEventListener('click', () => { setCand(sys.id, !cands().has(sys.id)); renderList(); renderDetail(); });
  $('btn-unsel').addEventListener('click', clearSel);
  el.querySelectorAll('[data-ref]').forEach(b => b.addEventListener('click', () => { S.ref = +b.dataset.ref; renderDetail(); if(b.closest('#pane-overview')) setTab('levels'); }));
  el.querySelectorAll('[data-cands]').forEach(b => b.addEventListener('click', () => { const k = srcKey(sys, sys.wells[+b.dataset.cands]); open.has(k) ? open.delete(k) : open.add(k); renderDetail(); }));
  el.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.accept]), {pod: b.dataset.pod, at: today}); refresh(); toast('Accepted ' + b.dataset.pod + ' as this supply well\'s OSE record'); }));
  el.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.reject]), {pod: null, at: today}); refresh(); }));
  el.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.undo]), undefined); refresh(); }));
  el.querySelectorAll('[data-intake]').forEach(inp => inp.addEventListener('change', () => { setIntake(sys, sys.wells[+inp.dataset.intake], inp.value); renderLevels(); }));
  renderFocusMap(sys); renderUsdm(); renderLevels(); renderPumping(sys);
}
// the depth that "water above the pump" is measured to: the pump intake depth entered for the well; with none entered, nothing is
// guessed - the deepest the pump can be is used instead and labelled as such: the bottom of the screen (OSE well log), else the
// bottom of the well (OSE, else NMED). A real pump intake is at or above that, so the trigger then fires late, never early.
function floorOf(w){
  const o = w._ose;
  if(o && o.pbot) return {ft: o.pbot, from: 'bottom of the screen (OSE ' + o.pod + ')', short: 'Bottom of screen'};
  if(o && o.depth) return {ft: o.depth, from: 'bottom of the well (OSE ' + o.pod + ')', short: 'Bottom of well'};
  if(w.depth) return {ft: w.depth, from: 'bottom of the well (NMED)', short: 'Bottom of well'};
  return null;
}
function intakeForRef(sys, ref){
  if(ref === undefined) ref = S.ref;
  const w = sys.wells.find(w => w._own.includes(ref)); if(!w) return null;
  const v = intakeOf(sys, w); if(v != null) return {ft: v, from: 'pump intake', short: 'Pump intake', entered: true};
  const f = floorOf(w); return f ? Object.assign({entered: false}, f) : {ft: null, from: ''};
}
async function renderLevels(){
  const sys = S.byId.get(S.sel); if(!sys) return;
  const trig = trigOf(sys.id), empty = $('lv-empty'), cv = $('lv-canvas'), stEl = $('lv-status'), trEl = $('lv-trig'), i = S.ref, token = (S.lvToken = (S.lvToken || 0) + 1);
  if(S.lvChart){ S.lvChart.destroy(); S.lvChart = null; }
  if(i == null){ empty.hidden = false; cv.style.display = 'none'; empty.textContent = `No well within ${Math.max(S.f.radius, 1)} mi of this system has water-level readings in the NM Unified Water Data API: no monitoring, a candidate for a new telemetry unit.`; stEl.innerHTML = trEl.innerHTML = ''; S.series = []; S.view = {t0: Math.floor(nowDec() - (trig.years || 30)), t1: nowDec(), whole: !trig.years}; renderPrecip(); return; }
  empty.hidden = false; cv.style.display = 'none'; empty.textContent = 'Loading readings from the NM Unified Water Data API…';
  // precipitation does not wait for the readings: drawn now without the comparison, again with it once they arrive
  S.series = []; S.view = {t0: Math.floor(nowDec() - (trig.years || 30)), t1: nowDec(), whole: !trig.years}; renderPrecip();
  const slow = setTimeout(() => { if(token === S.lvToken && !empty.hidden) empty.textContent = 'Still loading: the NM Unified Water Data API can take up to half a minute to wake up…'; }, 8000);
  let rs; try{ rs = await readingsOf(i); }catch(e){ clearTimeout(slow);
    if(token === S.lvToken){ empty.innerHTML = `The NM Unified Water Data API could not be reached (${esc(e.message || e)}). <button class="btn small" id="lv-retry">Try again</button>`; $('lv-retry').addEventListener('click', renderLevels); stEl.innerHTML = trEl.innerHTML = ''; }
    return; }
  clearTimeout(slow);
  if(token !== S.lvToken) return;
  const series = monthly(rs, trig.dropPumped), intake = intakeForRef(sys), st = status(series, trig, intake && intake.ft);
  S.status = st; S.series = series;
  if(i === refDefault(sys)){ S.lvl.set(sys.id, lvlResult(st, i)); updateLvlCells(); }   // the list's status column agrees with this page
  if(!series.length){ empty.textContent = 'This well has no readings that pass the reading filter.'; stEl.innerHTML = trEl.innerHTML = ''; S.view = {t0: Math.floor(nowDec() - (trig.years || 30)), t1: nowDec(), whole: !trig.years}; renderPrecip(); return; }
  empty.hidden = true; cv.style.display = '';
  const accent = cssv('--accent'), muted = cssv('--muted'), ink = cssv('--ink-2'), warn = cssv('--warn'), watch = cssv('--watch'), emerg = cssv('--emerg');
  const tEnd = nowDec(), t1 = series[series.length - 1].t, t0 = trig.years ? Math.max(Math.floor(series[0].t), Math.floor(tEnd - trig.years)) : Math.floor(series[0].t), shown = series.filter(p => p.t >= t0 - 1e-9);
  const BL = baseline(series.slice(0, -1), trig.baseFrom, trig.baseTo), cache = new Map();
  const bandAt = m => { if(!cache.has(m)){ const v = BL.forMonth(m); cache.set(m, v.length >= MIN_BASE ? {lo: pct(v, 1 - trig.pWatch / 100), w: pct(v, trig.pWatch / 100), x: pct(v, trig.pWarn / 100), mx: v[v.length - 1]} : null); } return cache.get(m); };
  const band = [];
  if(BL.seasonal){ for(let y = Math.floor(t0); y <= Math.floor(tEnd); y++) for(let m = 1; m <= 12; m++){ const t = y + (m - 0.5) / 12; if(t < t0 - 0.5 / 12 || t > tEnd + 0.5 / 12) continue; const b = bandAt(m); if(b) band.push({t, ...b}); } }
  else { const b = bandAt(1); if(b) band.push({t: t0, ...b}, {t: tEnd, ...b}); }
  const ds = [];
  if(band.length){
    ds.push({label: BL.seasonal ? 'Normal range for the time of year' : 'Normal range (whole baseline)', data: band.map(b => ({x: b.t, y: b.lo})), borderWidth: 0, pointRadius: 0, fill: false, order: 9});
    ds.push({label: '_hi', data: band.map(b => ({x: b.t, y: b.w})), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: hexA(accent, .16), order: 9});
    ds.push({label: `Watch (deeper than the ${trig.pWatch}th percentile)`, data: band.map(b => ({x: b.t, y: b.w})), borderColor: watch, borderWidth: 1.2, borderDash: [4, 3], pointRadius: 0, fill: false, order: 8});
    ds.push({label: `Warning (${trig.pWarn}th)`, data: band.map(b => ({x: b.t, y: b.x})), borderColor: warn, borderWidth: 1.2, borderDash: [4, 3], pointRadius: 0, fill: false, order: 8});
    ds.push({label: 'Emergency (deeper than any baseline reading)', data: band.map(b => ({x: b.t, y: b.mx})), borderColor: emerg, borderWidth: 1.2, borderDash: [2, 3], pointRadius: 0, fill: false, order: 8});
  }
  ds.push({label: 'Monthly depth to water', data: shown.map(p => ({x: p.t, y: p.v})), borderColor: hexA(ink, .55), borderWidth: 1, pointRadius: shown.length > 300 ? 0 : 2.5, pointBackgroundColor: accent, pointBorderColor: accent, tension: 0, order: 2,
    segment: {borderColor: c => (c.p1.parsed.x - c.p0.parsed.x) > 3 ? 'transparent' : undefined}});
  const lastP = series[series.length - 1], lc = cssv(LEVEL_VAR[st.level] || '--muted');
  ds.push({label: 'Latest reading', data: [{x: lastP.t, y: lastP.v}], pointRadius: 6, pointStyle: 'rectRot', borderColor: lc, backgroundColor: lc, showLine: false, order: 1});
  const hline = (label, y, color, dash) => ds.push({label, data: [{x: t0, y}, {x: tEnd, y}], borderColor: color, borderWidth: 1.6, borderDash: dash, pointRadius: 0, fill: false, order: 7});
  if(intake && intake.ft){ hline(intake.short + ' ' + fmt(intake.ft) + ' ft' + (intake.entered ? '' : ' (no pump depth entered)'), intake.ft, cssv('--ink-1'), intake.entered ? [] : [2, 3]); hline(`Warning: ${trig.ftWarn} ft of water above it`, intake.ft - trig.ftWarn, warn, [6, 4]); }
  S.view = {t0, t1: tEnd};
  S.lvChart = new Chart(cv.getContext('2d'), {type: 'line', data: {datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
    plugins: {swsSync: {on: true}, swsShade: {on: !!($('lv-shade') && $('lv-shade').checked)}, legend: {labels: {color: ink, usePointStyle: true, boxWidth: 10, filter: it => !it.text.startsWith('_')}},
      tooltip: {filter: it => !it.dataset.label.startsWith('_'), callbacks: {title: it => it.length ? decLabel(it[0].parsed.x) : '', label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(1)} ft`}}},
    scales: {x: timeAxis(t0, tEnd),
      y: {reverse: true, afterFit: fitY, ticks: {color: muted}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: 'Depth to water (ft below land surface)', color: muted}}}}});
  // status text
  const w = WL(i), ref = refList(sys).find(r => r.i === i), lbl = {normal: 'Normal', watch: 'Watch', warning: 'Warning', emergency: 'Emergency', none: st.stale ? 'No current status' : 'No status'}[st.level];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], win = m => [mon[(m + 10) % 12], mon[m - 1], mon[m % 12]].join('–');
  const bYrs = (trig.baseFrom || trig.baseTo) ? `${trig.baseFrom || 'start'}–${trig.baseTo || 'end'}` : 'the whole record';
  let why = `<b>Latest reading:</b> ${esc(lastP.last)}, ${fmt(lastP.v, 1)} ft below land surface at ${esc(w.name)}${ref && ref.own ? ' (one of the system\'s supply wells)' : ref ? ', a nearby well ' + dist(ref.d) + ' from the system' : ''}.`;
  if(st.rank != null) why += `<br><b>${st.seasonal ? 'Time of year' : 'History'}:</b> deeper than ${fmt(st.rank)}% of the ${st.nBase} ${st.seasonal ? win(lastP.m) + ' ' : ''}readings from ${bYrs}${st.seasonal ? '' : ' (too few readings for each time of year, so the whole record is the baseline)'}.`;
  else why += `<br>Fewer than ${MIN_BASE} baseline readings, so no level trigger can be set yet.`;
  if(st.above != null) why += `<br><b>Water above the ${esc(intake.from)}:</b> ${fmt(st.above, 1)} ft (at ${fmt(st.intake)} ft)${intake.entered ? '' : '. No pump depth has been entered, so this is the most water the pump could have; enter the pump intake depth in the table above'}.`;
  else if(intake && !intake.ft) why += '<br>No pump depth, screen or well depth is known for this well: enter the pump intake depth in the table above to add the water-above-the-pump trigger.';
  else if(!intake) why += '<br>This is a nearby well, not one of the system\'s supply wells, so only its level against its own history is used.';
  if(st.stale) why = `<b>No current status:</b> the latest reading is ${Math.floor(st.ageMonths / 12)} years old (it would have been <i>${esc(st.levelThen)}</i> then).<br>` + why;
  else if(st.ageMonths > 12) why += `<br><span class="up">The latest reading is ${Math.floor(st.ageMonths / 12)} year${st.ageMonths >= 24 ? 's' : ''} old.</span>`;
  const tr = trend10(series); if(tr) why += `<br><b>Trend:</b> ${tr.slope > 0 ? 'falling' : 'rising'} ${fmt(Math.abs(tr.slope), 2)} ft/yr (Theil-Sen, ${tr.from}–${tr.to}).`;
  stEl.innerHTML = `<div class="status ${st.level}"><div class="lvl"><i style="background:var(${LEVEL_VAR[st.level]})"></i>${lbl}</div><div class="why">${why}<span id="why-dm"></span><span id="why-precip"></span></div></div>`;
  whyDm();
  const dot = l => `<span class="dot" style="background:var(${LEVEL_VAR[l]})"></span>`;
  trEl.innerHTML = `<table>
    <tr><td colspan="2" class="grp">Level against the well's history</td></tr>
    <tr><td>${dot('watch')}Watch</td><td>deeper than the <input type="number" data-t="pWatch" aria-label="Watch percentile" min="50" max="99" value="${trig.pWatch}">th percentile of the baseline</td></tr>
    <tr><td>${dot('warning')}Warning</td><td>deeper than the <input type="number" data-t="pWarn" aria-label="Warning percentile" min="50" max="99" value="${trig.pWarn}">th percentile</td></tr>
    <tr><td>${dot('emergency')}Emergency</td><td>deeper than any baseline reading</td></tr>
    <tr><td colspan="2" class="grp">Water above the pump (supply wells only)</td></tr>
    <tr><td>${dot('watch')}Watch</td><td>less than <input type="number" data-t="ftWatch" aria-label="Watch: feet of water above the pump" min="0" value="${trig.ftWatch}"> ft</td></tr>
    <tr><td>${dot('warning')}Warning</td><td>less than <input type="number" data-t="ftWarn" aria-label="Warning: feet of water above the pump" min="0" value="${trig.ftWarn}"> ft</td></tr>
    <tr><td>${dot('emergency')}Emergency</td><td>less than <input type="number" data-t="ftEmerg" aria-label="Emergency: feet of water above the pump" min="0" value="${trig.ftEmerg}"> ft</td></tr>
  </table><p class="hint">Starting values. Set them with the system's operator; they are kept in this browser for this system and printed with the summary.</p>`;
  trEl.querySelectorAll('input[data-t]').forEach(inp => inp.addEventListener('change', () => { const v = +inp.value; if(isFinite(v)){ setTrig(sys.id, {[inp.dataset.t]: v}); renderLevels(); } }));
  S.layers.ref.clearLayers();   // the chart well: a plain ring (status colours stay off the map)
  [[5, '#fff'], [2.2, MAPC.ink]].forEach(([wt, c]) => L.circleMarker([w.lat, w.lon], {radius: 10, color: c, weight: wt, fill: false, interactive: false}).addTo(S.layers.ref));
  renderPrecip(); renderUsdm();
}
// the pumping data checks for one system: what was checked, what was found, and what was left out
function pumpChecksHtml(sys){
  const yrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b), pods = sys.wells.map(w => w._ose).filter(o => o && o.pump);
  const minor = {}; pods.forEach(o => Object.entries(o.anom_minor || {}).forEach(([k, n]) => { minor[k] = (minor[k] || 0) + n; }));
  const A = sys._anoms, fixed = sys._pumpFixed;
  const flagsHtml = sys._pumpFlags.length ? `<ul class="checks-found">${sys._pumpFlags.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : '<p class="hint" style="margin:4px 0 0">Nothing found: no flagged readings in the last six years, a recent last year and a plausible use per person.</p>';
  const fixedHtml = fixed.length ? `<div class="subh">Years whose total was corrected (${fixed.length})</div><div class="scroll-x"><table class="wells mini-t"><thead><tr><th>OSE year</th><th>As reported (OSE)</th><th>Used here</th><th>Difference</th></tr></thead><tbody>${fixed.slice().reverse().map(y => { const r = sys._pumpRep.get(y) || 0, c = sys._pumpYrs.get(y); return `<tr><td class="m">${y}</td><td class="m">${fmt(r, 2)} AF</td><td class="m">${fmt(c, 2)} AF</td><td class="m">${(c - r > 0 ? '+' : '') + fmt(c - r, 2)} AF</td></tr>`; }).join('')}</tbody></table></div>` : '';
  const anomHtml = A.length ? `<div class="subh">Flagged meter readings (${A.length})</div><div class="scroll-x"><table class="wells mini-t"><thead><tr><th>OSE year</th><th>OSE record</th><th>What</th><th>Amount</th><th>Explanation</th></tr></thead><tbody>${A.map(a => `<tr><td class="m">${a.y || '–'}</td><td class="m">${esc(a.pod)}<small>${esc(a.d || 'annual total')}</small></td><td title="${esc((ANOM[a.t] || ['', ''])[1])}">${esc(anomName(a.t))}</td><td class="m">${a.af == null ? '–' : fmt(a.af, 2) + ' AF'}</td><td class="x">${esc(a.x)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const minorTxt = Object.keys(minor).length ? `Minor, kept in the totals: ${Object.entries(minor).map(([k, n]) => `${n} ${anomName(k).toLowerCase()}`).join(', ')}.` : '';
  return `<div class="card">
    <h3>Pumping data checks<span class="spacer"></span><button class="btn mini noprint" id="pump-qc-csv">Checks (CSV)</button></h3>
    ${flagsHtml}${fixedHtml}${anomHtml}
    <details class="how noprint"><summary>What is checked and what is left out</summary>
      <ul><li>Every NMWRRS reading on the matched records' diversion meters was screened by the OSE Meter Harvester (pod_explorer.py). Negative entries, false rollovers, spikes and implausible pumping rates are left out of the totals; the years they fall in are marked ⚠. OSE's own yearly total is shown above where it differs from the cleaned total. ${esc(minorTxt)}</li>
      <li>Gallons per person per day below ${PUMP_CHECK.lowGpcd} or above ${PUMP_CHECK.highGpcd} is flagged: usually not every supply well is metered, or the population or a meter's units are off.</li>
      <li>A last metered year more than ${PUMP_CHECK.staleYears} years ago is flagged, and so is a year whose total is more than ${PUMP_CHECK.oddFactor} times, or less than a ${PUMP_CHECK.oddFactor}th of, the system's usual total in the years around it (often a missed or doubled reading the meter screening could not see). Every year stays in the chart and the table.</li>
      <li>The change compares the latest three years with the three before (or two with two, ending in the latest year or the one before), using only the meters that reported in every one of those years and no unusual year, so a meter added, dropped or missing does not read as a change in pumping.</li>
      <li>Hover a type for what it means; Help lists them all.</li></ul>
    </details>
  </div>`;
}
function pumpQcCsv(list){
  const rows = [['pws_id', 'system_name', 'check', 'ose_pod', 'supply_well', 'ose_year', 'read_date', 'amount_af', 'as_reported_af', 'used_af', 'explanation']];
  list.forEach(s => {
    s._pumpFlags.forEach(f => rows.push([s.id, s.name, 'system', '', '', '', '', '', '', '', f]));
    s._pumpOdd.forEach((f, y) => rows.push([s.id, s.name, 'unusual year', '', '', y, '', +s._pumpYrs.get(y).toFixed(3), '', '', `${f.toFixed(2)} times the usual total in the years around`]));
    s._pumpFixed.forEach(y => rows.push([s.id, s.name, 'total corrected', '', '', y, '', '', +(s._pumpRep.get(y) || 0).toFixed(3), +s._pumpYrs.get(y).toFixed(3), 'OSE yearly total differs from the cleaned readings']));
    s._anoms.forEach(a => rows.push([s.id, s.name, anomName(a.t), a.pod, a.well, a.y, a.d, a.af, '', '', a.x]));
  });
  return rows;
}
function renderPumping(sys){
  const cv = $('pump-canvas'); if(!cv) return;
  const yrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b), pods = sys.wells.map(w => w._ose).filter(o => o && o.pump), flagYr = new Set([...sys._anoms.map(a => a.y), ...sys._pumpOdd.keys()]);
  const pal = ['#0f6e63', '#2f7fc1', '#c1652f', '#6b4fa0', '#c9a227', '#1d8fb0', '#7e2418', '#485245'], muted = cssv('--muted'), ink = cssv('--ink-2'), ink1 = cssv('--ink-1');
  const ds = pods.map((o, k) => { const m = new Map(pumpRows(o).map(r => [r.y, r.cln != null ? r.cln : r.rep])); return {type: 'bar', label: o.pod, data: yrs.map(y => m.get(y) || 0), backgroundColor: pal[k % pal.length], stack: 'p', yAxisID: 'y', order: 2}; });
  if(sys.pop > 0) ds.push({type: 'line', label: 'Gallons per person per day', data: yrs.map(y => y === S.partialYr ? null : sys._pumpYrs.get(y) * 325851 / 365 / sys.pop), borderColor: ink1, backgroundColor: ink1, pointRadius: 3, borderWidth: 1.5, yAxisID: 'g', order: 1, spanGaps: true});
  S.pumpChart = new Chart(cv.getContext('2d'), {data: {labels: yrs.map(y => (flagYr.has(y) ? '⚠ ' : '') + y + (y === S.partialYr ? ' (partial)' : '')), datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false,
    plugins: {legend: {labels: {color: ink, boxWidth: 10}}, tooltip: {callbacks: {label: c => `${c.dataset.label}: ${c.parsed.y == null ? '–' : c.parsed.y.toFixed(c.dataset.yAxisID === 'g' ? 0 : 2)} ${c.dataset.yAxisID === 'g' ? 'gal/person/day' : 'AF'}`}}},
    scales: {x: {stacked: true, ticks: {color: muted}, grid: {display: false}}, y: {stacked: true, ticks: {color: muted}, title: {display: true, text: 'Acre-feet', color: muted}, grid: {color: 'rgba(125,136,115,.2)'}},
      g: {position: 'right', ticks: {color: muted}, title: {display: true, text: 'Gal/person/day', color: muted}, grid: {display: false}, beginAtZero: true}}}});
}
function renderFocusMap(sys){
  const g = S.layers.focus; g.clearLayers(); S.layers.ref.clearLayers();
  const lg = $('map-legend'); if(lg) lg.classList.add('has-sel');
  const pts = [], radM = S.f.radius * 1609.344;
  (sys.area || []).forEach(r => { L.polygon(r.map(p => [p[1], p[0]]), {color: cssv('--accent'), weight: 1.5, fillOpacity: .06, interactive: false}).addTo(g); r.forEach(p => pts.push([p[1], p[0]])); });
  sys.wells.forEach(w => L.circle([w.lat, w.lon], {radius: radM, color: cssv('--muted'), weight: 1, dashArray: '4 4', fill: false, interactive: false}).addTo(g));
  // nearby wells (triangles) first, so the supply wells (diamonds) sit on top
  refList(sys).forEach(r => { const w = WL(r.i);
    if(r.own){ const sw = sys.wells.find(x => x._own.includes(r.i)); if(sw && S.map.distance([sw.lat, sw.lon], [w.lat, w.lon]) < 30){ pts.push([w.lat, w.lon]); return; } }   // shown by its supply well's diamond
    const mk = new TriMarker([w.lat, w.lon], {radius: 5.5, color: MAPC.edge, weight: 1, fillColor: r.own ? MAPC.own : MAPC.near, fillOpacity: 1});
    mk.bindTooltip(`<b>${esc(w.name)}</b> · ${r.own ? 'water levels in a supply well' : 'nearby well, ' + dist(r.d)}<br>${esc(w.source)} · ${w.first.slice(0, 4)}–${w.last.slice(0, 4)}, ${w.n} readings · click to chart`);
    mk.on('click', () => { if(S.drawing) return; S.ref = r.i; renderDetail(); setTab('levels'); }); mk.addTo(g);
    if(r.own || r.d < radM * 0.6) pts.push([w.lat, w.lon]); });
  sys.wells.forEach(w => { const mon = w._own.length > 0;
    const mk = new DiaMarker([w.lat, w.lon], mon ? {radius: 6.5, color: '#fff', weight: 1.4, fillColor: MAPC.own, fillOpacity: 1} : {radius: 6.5, color: MAPC.ink, weight: 1.6, fillColor: '#fff', fillOpacity: 1});
    mk.bindTooltip(`<b>${esc(w.name || 'Supply well')}</b> · supply ${w.water === 'SW' ? 'source (surface water)' : 'well'}${w._ose ? '<br>OSE ' + esc(w._ose.pod) : ''}<br>${mon ? 'Water levels: ' + w._own.map(i => esc(WL(i).name)).join(', ') + ' · click to chart' : 'No water-level readings'}`);
    if(mon) mk.on('click', () => { if(S.drawing) return; S.ref = w._own[0]; renderDetail(); setTab('levels'); });
    mk.addTo(g); pts.push([w.lat, w.lon]); });
  if(S.fitFor !== sys.id){ S.fitFor = sys.id; try{ if(pts.length) S.map.fitBounds(L.latLngBounds(pts).pad(0.15), {maxZoom: 14, animate: false}); }catch(e){} }
}

// ---- charts: one background (so PNGs aren't transparent), time charts lined up with one hover line (as in the drought tool) -------
const Y_W = 70;   // width given to every time chart's left axis, so the time charts line up
function fitY(scale){ scale.width = Y_W; }
Chart.register({id: 'swsBg', beforeDraw(c){ const x = c.ctx; x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = cssv('--surface-1') || '#fff'; x.fillRect(0, 0, c.width, c.height); x.restore(); }});
const hover = {t: null};
// drought weeks behind the water levels: weeks when at least half of the chosen area is in D1 or worse, coloured by the worst
// category covering at least half
Chart.register({id: 'swsShade',
  beforeDatasetsDraw(c){
    if(!(c.options.plugins.swsShade || {}).on) return;
    const runs = usdmRuns(); if(!runs.length) return;
    const xs = c.scales.x, A = c.chartArea, k = c.ctx; k.save();
    runs.forEach(([a, b, cat]) => { if(b < xs.min || a > xs.max) return; const x0 = xs.getPixelForValue(Math.max(a, xs.min)), x1 = xs.getPixelForValue(Math.min(b, xs.max));
      k.fillStyle = hexA(DM_COLORS[cat], cat >= 3 ? .16 : .24); k.fillRect(x0, A.top, Math.max(1, x1 - x0), A.bottom - A.top); });
    k.restore();
  }});
Chart.register({id: 'swsSync',
  afterEvent(c, args){
    if(!(c.options.plugins.swsSync || {}).on) return;
    const e = args.event, xs = c.scales.x; if(!xs) return;
    const t = e.type === 'mouseout' || e.x < c.chartArea.left || e.x > c.chartArea.right ? null : xs.getValueForPixel(e.x);
    if(t === hover.t) return; hover.t = t;
    Object.values(Chart.instances).forEach(o => { if(o !== c && (o.options.plugins.swsSync || {}).on) o.draw(); });
  },
  afterDatasetsDraw(c){
    if(!(c.options.plugins.swsSync || {}).on || hover.t == null) return;
    const xs = c.scales.x; if(hover.t < xs.min || hover.t > xs.max) return;
    const x = xs.getPixelForValue(hover.t), A = c.chartArea, k = c.ctx;
    k.save(); k.strokeStyle = cssv('--ink-2'); k.globalAlpha = .5; k.lineWidth = 1; k.beginPath(); k.moveTo(x, A.top); k.lineTo(x, A.bottom); k.stroke();
    k.globalAlpha = .9; k.fillStyle = cssv('--ink-2'); k.font = '10px ' + (cssv('--font-mono') || 'monospace'); k.fillText(decLabel(hover.t), Math.min(x + 4, A.right - 60), A.top + 10); k.restore();
  }});
function savePng(id, sys){
  const c = Chart.getChart(id); if(!c){ toast('Nothing to save yet'); return; }
  const a = document.createElement('a'); a.href = c.toBase64Image('image/png', 1);
  a.download = `${sys ? sys.id + '_' : ''}${{'lv-canvas': 'water_levels', 'pr-canvas': 'precipitation', 'cmp-canvas': 'water_level_vs_precipitation', 'k-canvas': 'precipitation_period', 'dm-canvas': 'drought_monitor', 'pump-canvas': 'pumping'}[id] || id}.png`;
  document.body.appendChild(a); a.click(); a.remove();
}
// normal scores (Blom): ranks to standard normal quantiles, as in the drought tool's SGI and SPI
function normInv(p){
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924], b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857],
    c = [-7.78489400243029e-3, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878], d = [7.78469570904146e-3, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q0 = 0.02425; let q, r;
  if(p < q0){ q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if(p > 1 - q0){ q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - .5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
function normalScores(v){ const n = v.length, idx = v.map((x, i) => i).sort((i, j) => v[i] - v[j]), out = new Array(n); let i = 0;
  while(i < n){ let j = i; while(j + 1 < n && v[idx[j + 1]] === v[idx[i]]) j++; const z = normInv(((i + j) / 2 + 1 - .375) / (n + .25)); for(let k = i; k <= j; k++) out[idx[k]] = z; i = j + 1; }
  return out; }

// ---- precipitation (PRISM 4 km through RCC-ACIS, live) and the drought indicator ----------------------------------------------
const PRISM_URL = 'https://grid2.rcc-acis.org/GridData';
const prismCache = new Map();
async function prismMonthly(lat, lon){
  const key = lat.toFixed(3) + ',' + lon.toFixed(3); if(prismCache.has(key)) return prismCache.get(key);
  const p = (async () => {
    const now = new Date(), ed = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const r = await fetchT(PRISM_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({loc: lon.toFixed(4) + ',' + lat.toFixed(4), sdate: '1895-01', edate: ed, grid: '21', elems: [{name: 'pcpn', interval: 'mly', duration: 'mly', reduce: 'sum'}]})});
    if(!r.ok) throw new Error('RCC-ACIS HTTP ' + r.status);
    const j = await r.json(); if(j.error) throw new Error(j.error);
    return (j.data || []).map(([d, v]) => ({y: +d.slice(0, 4), m: +d.slice(5, 7), v: v == null || v < 0 ? null : +v}));
  })();
  prismCache.set(key, p); p.catch(() => prismCache.delete(key)); return p;
}
// whole calendar or water years only (a partial year would read as a dry year)
function yearlyPrecip(mo, wy){ const acc = new Map(); mo.forEach(r => { if(r.v == null) return; const y = wy && r.m >= 10 ? r.y + 1 : r.y, a = acc.get(y) || {s: 0, n: 0}; a.s += r.v; a.n++; acc.set(y, a); });
  const out = new Map(); acc.forEach((a, y) => { if(a.n === 12) out.set(y, a.s); }); return out; }
// the chosen well's yearly median depth to water, from the monthly values (same filter as the chart)
function yearlyLevel(series, wy){ const by = new Map(); (series || []).forEach(p => { const y = wy && p.m >= 10 ? p.y + 1 : p.y; if(!by.has(y)) by.set(y, []); by.get(y).push(p.v); });
  const out = new Map(); by.forEach((v, y) => out.set(y, median(v))); return out; }
function compare(level, P, detrend){
  // water level as a standardized index: shallower water = higher (depth is negated), trend optionally removed
  const yv = [...level.entries()].sort((a, b) => a[0] - b[0]).map(([y, d]) => [y, -d]);
  if(yv.length < 10) return null;
  let res = yv;
  if(detrend){ const sl = theilSen(yv.map(p => p[0]), yv.map(p => p[1])), ic = median(yv.map(p => p[1] - sl * p[0])); res = yv.map(([y, v]) => [y, v - (ic + sl * y)]); }
  const gz = normalScores(res.map(p => p[1])), sgi = new Map(res.map((p, i) => [p[0], gz[i]]));
  const spiK = (k, P) => { const acc = []; P.forEach((v, y) => { let s = 0, n = 0; for(let j = 0; j < k; j++){ const x = P.get(y - j); if(x != null){ s += x; n++; } } if(n === k) acc.push([y, s / k]); });
    acc.sort((a, b) => a[0] - b[0]); if(acc.length < 10) return null; const z = normalScores(acc.map(p => p[1])); return {spi: new Map(acc.map((p, i) => [p[0], z[i]])), mean: new Map(acc)}; };
  const corr = spi => { const pr = []; sgi.forEach((v, y) => { if(spi.has(y)) pr.push([spi.get(y), v]); }); if(pr.length < 10) return null;
    const mx = pr.reduce((t, p) => t + p[0], 0) / pr.length, my = pr.reduce((t, p) => t + p[1], 0) / pr.length; let sxy = 0, sxx = 0, syy = 0;
    pr.forEach(([x, y]) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }); return {r: sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, n: pr.length}; };
  const all = []; let best = null;
  for(let k = 1; k <= 15; k++){ const s = spiK(k, P); if(!s) continue; const c = corr(s.spi); if(!c) continue; const e = {k, r: c.r, n: c.n, spi: s.spi, mean: s.mean}; all.push(e); if(!best || c.r > best.r) best = e; }
  if(!best) return null;
  // Could it be chance? The same search with the years of precipitation shuffled (unrelated to the water level) gives the
  // chance of a match this strong; picking the best of 15 periods, and slow-changing water levels, make high r common by chance.
  const ys = [...P.keys()].sort((a, b) => a - b), vals = ys.map(y => P.get(y)), rand = rng(20261123), maxes = [], geK = new Map(all.map(e => [e.k, 0]));
  for(let n = 0; n < SURROGATES; n++){
    for(let i = vals.length - 1; i > 0; i--){ const j = Math.floor(rand() * (i + 1)), t = vals[i]; vals[i] = vals[j]; vals[j] = t; }
    const Q = new Map(ys.map((y, i) => [y, vals[i]])); let mx = -1;
    for(const e of all){ const s = spiK(e.k, Q), c = s && corr(s.spi); if(!c) continue; if(c.r > mx) mx = c.r; if(c.r >= e.r) geK.set(e.k, geK.get(e.k) + 1); }
    maxes.push(mx);
  }
  maxes.sort((a, b) => a - b);
  best.p = (maxes.filter(m => m >= best.r).length + 1) / (SURROGATES + 1);   // for the best of the 15 periods
  all.forEach(e => { e.pOne = (geK.get(e.k) + 1) / (SURROGATES + 1); });     // for one period chosen beforehand
  return {best, all, sgi, years: yv.map(p => p[0]), r95: pct(Float64Array.from(maxes), .95)};
}
const SURROGATES = 300;
function rng(seed){ let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }   // the same answer every time
// how dry the last k years have been: the latest k-year total against every k-year period since 1895
function kYearStanding(P, k){
  const ys = [...P.keys()].sort((a, b) => a - b), sums = [];
  ys.forEach(y => { let s = 0, n = 0; for(let j = 0; j < k; j++){ const v = P.get(y - j); if(v != null){ s += v; n++; } } if(n === k) sums.push([y, s / k]); });
  if(sums.length < 20) return null;
  const last = sums[sums.length - 1], vals = sums.map(p => p[1]), mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return {k, to: last[0], from: last[0] - k + 1, avg: last[1], pctOfMean: last[1] / mean * 100, drierThan: vals.filter(v => v > last[1]).length / vals.length * 100, n: vals.length};
}
async function renderPrecip(){
  const sys = S.byId.get(S.sel); if(!sys || !$('pr-canvas')) return;
  const token = (S.prToken = (S.prToken || 0) + 1), find = $('pr-find');
  ['pr-canvas', 'cmp-canvas', 'k-canvas'].forEach(id => { const c = Chart.getChart(id); if(c) c.destroy(); });
  let mo; try{ mo = await prismMonthly(sys.lat, sys.lon); }catch(e){ if(token === S.prToken){ find.innerHTML = `PRISM precipitation could not be loaded from RCC-ACIS (${esc(e.message || e)}). <button class="btn small" id="pr-retry">Try again</button>`; $('pr-retry').addEventListener('click', renderPrecip); $('why-precip') && ($('why-precip').innerHTML = ''); } return; }
  if(token !== S.prToken || !$('pr-canvas')) return;
  const wy = $('pr-year').value === 'wy', P = yearlyPrecip(mo, wy), ys = [...P.keys()].sort((a, b) => a - b);
  if(!ys.length){ find.textContent = 'No complete years of PRISM precipitation here.'; return; }
  const mean = ys.reduce((t, y) => t + P.get(y), 0) / ys.length, ylab = wy ? 'water year' : 'year';
  const C = S.series && S.series.length ? compare(yearlyLevel(S.series, wy), P, $('pr-detrend').checked) : null;
  const pick = $('pr-k').value, E = C ? (pick === 'best' ? C.best : (C.all.find(e => e.k === +pick) || C.best)) : null;
  const k = E ? E.k : (pick === 'best' ? 3 : +pick), stand = kYearStanding(P, k);
  S.precip = {P, ys, mean, wy, C, E, k, stand};
  // findings
  const w = S.ref != null ? WL(S.ref) : null;
  let txt = '';
  if(E){
    const p = pick === 'best' ? C.best.p : E.pOne, chance = `a match this strong came up in ${p < .01 ? 'under 1' : fmt(p * 100)}% of ${SURROGATES} tries with the years of precipitation shuffled${pick === 'best' ? ' and the best of the 15 periods picked each time' : ''}`;
    if(p <= .05) txt += `<b>The water level at ${esc(w.name)} follows precipitation over the last ${E.k} ${ylab}${E.k === 1 ? '' : 's'}</b> (correlation ${E.r.toFixed(2)} over ${E.n} years; ${chance}, so it is unlikely to be chance). `
      + (E.r >= .5 ? 'Precipitation explains much of its year-to-year change, so precipitation deficits are a usable early warning here.' : 'The link is moderate: precipitation is one influence among others (pumping, a deep or distant source).');
    else txt += `<b>No reliable link between the water level at ${esc(w.name)} and precipitation.</b> The ${pick === 'best' ? 'best match' : 'chosen period'}, ${E.k} ${ylab}${E.k === 1 ? '' : 's'} (correlation ${E.r.toFixed(2)} over ${E.n} years), could be chance: ${chance}. The water level itself is the better trigger here.`;
  }
  else txt += S.series && S.series.length ? `Too few years with both a water level and precipitation (at least 10) to compare them. ` : 'No water-level well to compare with. ';
  if(stand) txt += `<br><b>Drought indicator:</b> the ${k} ${ylab}${k === 1 ? '' : 's'} ${stand.from === stand.to ? stand.to : stand.from + '–' + stand.to} averaged ${stand.avg.toFixed(1)} in a year, ${fmt(stand.pctOfMean)}% of the long-term average: drier than ${fmt(stand.drierThan)}% of ${k}-year periods since ${ys[0] + k - 1}.`;
  find.innerHTML = txt;
  if($('why-precip')) $('why-precip').innerHTML = stand ? `<br><b>Precipitation, last ${k} yr:</b> ${fmt(stand.pctOfMean)}% of average (drier than ${fmt(stand.drierThan)}% of ${k}-year periods since ${ys[0] + k - 1}).` : '';
  const muted = cssv('--muted'), ink = cssv('--ink-2'), grid = 'rgba(125,136,115,.2)', wet = cssv('--rise'), dry = '#b07a3c';
  // the same window as the water levels (whole years, to today); the whole precipitation record when the whole record is shown
  const range = S.view ? (S.view.whole ? {min: Math.min(S.view.t0, ys[0]), max: S.view.t1} : {min: S.view.t0, max: S.view.t1}) : {min: ys[0], max: nowDec()};
  const inR = y => y + 1 > range.min && y < range.max;
  new Chart($('pr-canvas').getContext('2d'), {type: 'bar', data: {datasets: [
    {label: 'Yearly precipitation (in)', data: ys.filter(inR).map(y => ({x: y + .5, y: P.get(y)})), backgroundColor: ys.filter(inR).map(y => hexA(P.get(y) >= mean ? wet : dry, .75)), barPercentage: .92, categoryPercentage: 1, order: 2},
    ...(stand ? [{type: 'line', label: `${k}-${ylab} running mean`, data: ys.map(y => { let s = 0, n = 0; for(let j = 0; j < k; j++){ const v = P.get(y - j); if(v != null){ s += v; n++; } } return n === k && inR(y) ? {x: y + .5, y: s / k} : null; }).filter(Boolean), borderColor: cssv('--ink-1'), borderWidth: 1.5, pointRadius: 0, order: 1}] : []),
    {type: 'line', label: `Average ${mean.toFixed(1)} in (${ys[0]}–${ys[ys.length - 1]})`, data: [{x: range.min, y: mean}, {x: range.max, y: mean}], borderColor: muted, borderDash: [4, 4], borderWidth: 1, pointRadius: 0, order: 0}]},
    options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false, plugins: {swsSync: {on: true}, legend: {labels: {color: ink, boxWidth: 10}}, tooltip: {callbacks: {title: it => it.length ? String(Math.floor(it[0].parsed.x)) : '', label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(2)} in`}}},
      scales: {x: timeAxis(range.min, range.max), y: {afterFit: fitY, beginAtZero: true, ticks: {color: muted}, grid: {color: grid}, title: {display: true, text: 'Inches', color: muted}}}}});
  // comparison and period charts
  const ce = $('cmp-empty'); $('cmp-wrap').style.display = E ? '' : 'none'; if($('cmp-png')) $('cmp-png').hidden = !E;
  if(E){
    ce.hidden = true;
    const yrs = C.years.filter(y => y >= range.min - 1);
    new Chart($('cmp-canvas').getContext('2d'), {type: 'line', data: {datasets: [
      {label: 'Water level (standardized, shallower = up)', data: C.years.map(y => ({x: y + .5, y: C.sgi.get(y)})), borderColor: cssv('--accent'), backgroundColor: cssv('--accent'), pointRadius: 2, borderWidth: 1.5, spanGaps: false},
      {label: `Precipitation, ${E.k}-yr (standardized)`, data: [...E.spi.entries()].filter(([y]) => y >= C.years[0] - 1).map(([y, v]) => ({x: y + .5, y: v})), borderColor: wet, borderWidth: 1.2, pointRadius: 0, borderDash: [5, 3]}]},
      options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false, plugins: {swsSync: {on: true}, legend: {labels: {color: ink, boxWidth: 10}}, tooltip: {callbacks: {title: it => it.length ? String(Math.floor(it[0].parsed.x)) : '', label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(2)}`}}},
        scales: {x: timeAxis(Math.min(range.min, C.years[0]), range.max, true), y: {afterFit: fitY, ticks: {color: muted}, grid: {color: grid}, title: {display: true, text: 'Standard deviations', color: muted}}}}});
    new Chart($('k-canvas').getContext('2d'), {type: 'bar', data: {labels: C.all.map(e => e.k + ' yr'), datasets: [{label: 'Correlation with the water level', data: C.all.map(e => e.r), backgroundColor: C.all.map(e => e.k === E.k ? cssv('--accent') : hexA(muted, .55)), order: 2},
      {type: 'line', label: 'Best match reached by chance in 5% of shuffled tries', data: C.all.map(() => C.r95), borderColor: cssv('--warn'), borderDash: [5, 4], borderWidth: 1.4, pointRadius: 0, order: 1}]},
      options: {responsive: true, maintainAspectRatio: false, animation: false, plugins: {legend: {display: true, labels: {color: ink, boxWidth: 10, filter: it => it.datasetIndex === 1}}, tooltip: {callbacks: {label: c => c.datasetIndex ? `chance level r = ${c.parsed.y.toFixed(2)}` : `r = ${c.parsed.y.toFixed(2)} (${C.all[c.dataIndex].n} years; by chance in ${fmt(C.all[c.dataIndex].pOne * 100)}% of shuffled tries for this period alone)`}}},
        scales: {x: {ticks: {color: muted}, grid: {display: false}, title: {display: true, text: 'Years of precipitation summed', color: muted}}, y: {min: -1, max: 1, ticks: {color: muted, stepSize: 0.5}, grid: {color: grid}, title: {display: true, text: 'Correlation', color: muted}}}}});
  } else { ce.hidden = false; ce.textContent = S.series && S.series.length ? 'Too few years with both a water level and precipitation to compare (at least 10).' : 'No water-level well to compare with.'; }
}
function precipCsv(){
  const sys = S.byId.get(S.sel), R = S.precip; if(!sys || !R) return;
  const rows = [['# system', sys.id, sys.name], ['# precipitation', 'PRISM 4 km monthly grid through RCC-ACIS at', sys.lat.toFixed(4), sys.lon.toFixed(4), R.wy ? 'water years (Oct-Sep)' : 'calendar years'],
    ['# comparison', R.E ? `water level at ${WL(S.ref).name} against ${R.E.k}-year precipitation, r = ${R.E.r.toFixed(3)} over ${R.E.n} years; chance of a match this strong ${(($('pr-k').value === 'best' ? R.C.best.p : R.E.pOne) * 100).toFixed(1)}% (${SURROGATES} shuffles)` : 'none', R.C && $('pr-detrend').checked ? 'long-term trend removed' : ''],
    ['year', 'precipitation_in', `precip_${R.k}yr_mean_in`, `spi_${R.E ? R.E.k : R.k}yr`, 'water_level_median_ft_below_surface', 'sgi']];
  const lv = yearlyLevel(S.series, R.wy);
  R.ys.forEach(y => { let s = 0, n = 0; for(let j = 0; j < R.k; j++){ const v = R.P.get(y - j); if(v != null){ s += v; n++; } }
    rows.push([y, +R.P.get(y).toFixed(3), n === R.k ? +(s / R.k).toFixed(3) : '', R.E && R.E.spi.has(y) ? +R.E.spi.get(y).toFixed(3) : '', lv.has(y) ? +lv.get(y).toFixed(2) : '', R.C && R.C.sgi.has(y) ? +R.C.sgi.get(y).toFixed(3) : '']); });
  downloadCsv(`precipitation_${sys.id}.csv`, rows);
}

function pumpCsv(sys){
  const rows = [['# system', sys.id, sys.name, 'population', sys.pop], ['# cleaned_af leaves out the meter readings the OSE Meter Harvester flags as bad for totals; as_reported_af is OSE\'s Year/Amount table'],
    ['ose_pod', 'supply_well', 'ose_year', 'as_reported_af', 'cleaned_af', 'flagged_readings', 'partial_year']];
  sys.wells.forEach(w => { const o = w._ose; if(o && o.pump) pumpRows(o).forEach(r => rows.push([o.pod, w.name, r.y, r.rep, r.cln, (o.anom || []).filter(a => a[1] === r.y).map(a => anomName(a[0])).join('; '), r.y === S.partialYr ? 'yes' : ''])); });
  downloadCsv(`pumping_${sys.id}.csv`, rows);
}

// ---- decisions (candidates, accepted and rejected matches, pump intake depths, triggers) --------------------------------------
// Kept in this browser as you make them. "Save as file" writes them as data/project-decisions.js; uploaded with the site, everyone's
// page takes them in once (each time the file changes), and later changes in a browser stay that browser's own.
const DEC_KEYS = {matches: 'swsMatch', intakes: 'swsIntake', triggers: 'swsTrig'};
function mergeDecisions(d, overwrite){
  let n = 0;
  if(Array.isArray(d.candidates)){ const c = cands(); d.candidates.forEach(id => { if(S.byId.has(id) && !c.has(id)){ c.add(id); n++; } }); store.set('swsCand', [...c]); }
  for(const [k, key] of Object.entries(DEC_KEYS)){ const v = d[k]; if(!v || typeof v !== 'object') continue; const cur = store.get(key, {});
    Object.keys(v).forEach(x => { if((overwrite || !(x in cur)) && JSON.stringify(cur[x]) !== JSON.stringify(v[x])){ cur[x] = v[x]; n++; } }); store.set(key, cur); }
  S.choices = null; S.cands = null; return n;
}
function saveDecisions(){
  const d = {saved: new Date().toISOString(), note: 'Decisions from the NM Small Water Systems Drought Tool', candidates: [...cands()], matches: choices(), intakes: store.get('swsIntake', {}), triggers: store.get('swsTrig', {})};
  const js = '/* Project decisions for the NM Small Water Systems Drought Tool: candidates, well matches, pump intake depths and triggers.\n'
    + '   Saved from the page with "Save as file". Put it in the site\'s data folder as project-decisions.js and upload it; every\n'
    + '   visitor\'s page then takes these in once. Change the ?v= after project-decisions.js in index.html when you replace it. */\n'
    + '(window.SWS_DATA = window.SWS_DATA || {})["decisions"] = ' + JSON.stringify(d, null, 1) + ';\n';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([js], {type: 'text/javascript'})); a.download = 'project-decisions.js'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast(`Saved ${d.candidates.length} candidates, ${Object.keys(d.matches).length} matches, ${Object.keys(d.intakes).length} intake depths, ${Object.keys(d.triggers).length} systems' triggers`);
}
async function loadDecisionsFile(file){
  const txt = await file.text(), m = /=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(txt.trim()), d = JSON.parse(m ? m[1] : txt);
  if(!d || typeof d !== 'object' || !('candidates' in d || 'matches' in d)) throw new Error('not a decisions file');
  const n = mergeDecisions(d, true); refresh(); toast(n ? `${n} decision${n === 1 ? '' : 's'} loaded from ${file.name}` : 'Nothing new in ' + file.name);
}
function applyProjectDecisions(){
  const d = (window.SWS_DATA || {}).decisions; if(!d || !d.saved || store.get('swsDecApplied', null) === d.saved) return;
  const n = mergeDecisions(d, false); store.set('swsDecApplied', d.saved);
  if(n) setTimeout(() => toast(`${n} project decision${n === 1 ? '' : 's'} taken in from data/project-decisions.js`), 800);
}

// ---- Drought Monitor history: SWITCHED OFF. It needs weekly updates, so index.html does not load data/usdm.js (or pako). Everything
// below stays ready: uncomment those two lines in index.html (and run tools/build_drought.py to refresh the file) and the Drought
// Monitor card, the drought-week shading on the hydrograph and the status line come back. With no data/usdm.js, none of it shows. --
const USDM = (() => { try{
  const b64 = (window.SWS_DATA || {}).usdm_b64; if(!b64 || !window.pako) return null;
  const bin = atob(b64), u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const s = JSON.parse(pako.inflate(u, {to: 'string'})), c = {};
  Object.keys(s.c).forEach(f => { c[f] = s.c[f].map(col => { let v = 0; return col.map(d => (v += d) / 10); }); });
  const t0 = Date.parse(s.first + 'T00:00:00Z'), dates = [], x = [];
  for(let i = 0; i < s.n; i++){ const d = new Date(t0 + i * 7 * 864e5); dates.push(d.toISOString().slice(0, 10)); const y = d.getUTCFullYear(); x.push(y + (d - Date.UTC(y, 0, 1)) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1))); }
  return {c, dates, x, last: s.last, h10_last: s.h10_last, names: s.names};
}catch(e){ console.warn('Drought Monitor history', e); return null; } })();
const usdmArea = () => S.usdmArea && USDM && USDM.c[S.usdmArea] ? S.usdmArea : null;
function setupUsdmArea(sys){
  const sel = $('dm-area'); if(!sel) return;
  if(!USDM){ sel.innerHTML = '<option>not available</option>'; sel.disabled = true; S.usdmArea = null; return; }
  const opts = [sys.huc10 && USDM.c[sys.huc10] ? [sys.huc10, 'HUC-10: ' + USDM.names[sys.huc10]] : null, sys.fips && USDM.c[sys.fips] ? [sys.fips, USDM.names[sys.fips]] : null, ['NM', 'New Mexico']].filter(Boolean);
  const want = store.get('swsDmArea', 'huc10'), pickKey = want === 'county' ? sys.fips : want === 'NM' ? 'NM' : sys.huc10;
  S.usdmArea = opts.some(o => o[0] === pickKey) ? pickKey : opts[0][0];
  sel.innerHTML = opts.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join(''); sel.value = S.usdmArea;
  sel.addEventListener('change', () => { S.usdmArea = sel.value; store.set('swsDmArea', sel.value === 'NM' ? 'NM' : sel.value === sys.fips ? 'county' : 'huc10'); S.runs = null; renderUsdm(); if(S.lvChart) S.lvChart.draw(); whyDm(); });
  S.runs = null;
}
// the worst category covering at least half of the area each week, grouped into runs of D1 or worse
function usdmRuns(){
  const a = usdmArea(); if(!a) return [];
  if(S.runs && S.runs.a === a) return S.runs.r;
  const c = USDM.c[a], r = []; let cur = null;
  USDM.x.forEach((x, i) => { let cat = -1; for(let k = 4; k >= 1; k--) if(c[k][i] >= 50){ cat = k; break; }
    const x1 = i + 1 < USDM.x.length ? USDM.x[i + 1] : x + 7 / 365.25;
    if(cat >= 1){ if(cur && cur[2] === cat && Math.abs(cur[1] - x) < 1e-6) cur[1] = x1; else { cur = [x, x1, cat]; r.push(cur); } } else cur = null; });
  S.runs = {a, r}; return r;
}
function usdmNow(a){ const c = USDM.c[a], i = USDM.x.length - 1; let cat = -1; for(let k = 4; k >= 0; k--) if(c[k][i] >= 50){ cat = k; break; } return {cat, pct: c.map(col => col[i]), date: USDM.dates[i]}; }
function whyDm(){
  const el = $('why-dm'), a = usdmArea(); if(!el) return; if(!a){ el.innerHTML = ''; return; }
  const n = usdmNow(a);
  el.innerHTML = `<br><b>Drought Monitor, ${esc(USDM.names[a])}:</b> ${n.cat >= 0 ? `D${n.cat} ${DM_NAMES[n.cat]} or worse over at least half the area` : 'less than half the area abnormally dry or worse'} (week of ${n.date}; D1+ ${fmt(n.pct[1])}%).`;
}
function renderUsdm(){
  const cv = $('dm-canvas'), find = $('dm-find'); if(!cv) return;
  const old = Chart.getChart('dm-canvas'); if(old) old.destroy();
  const a = usdmArea();
  if(!a){ find.textContent = USDM ? 'No Drought Monitor figures for this system\'s area.' : 'The Drought Monitor history file (data/usdm.js) is missing; build it with tools/build_drought.py.'; return; }
  const c = USDM.c[a], n = usdmNow(a), yrs5 = USDM.x[USDM.x.length - 1] - 5;
  let w5 = 0, n5 = 0; USDM.x.forEach((x, i) => { if(x >= yrs5){ n5++; if(c[2][i] >= 50) w5++; } });
  let longest = 0, run = 0, runEnd = null, lEnd = null; USDM.x.forEach((x, i) => { if(c[2][i] >= 50){ run++; if(run > longest){ longest = run; lEnd = USDM.dates[i]; } } else run = 0; });
  find.innerHTML = `<b>${esc(USDM.names[a])}, week of ${n.date}:</b> ${n.cat >= 0 ? `D${n.cat} (${DM_NAMES[n.cat]}) or worse covers at least half the area` : 'less than half the area is abnormally dry or worse'}; ${fmt(n.pct[1])}% in moderate drought or worse.`
    + `<br>Severe drought (D2+) over at least half the area in ${fmt(w5 / n5 * 100)}% of the weeks in the last five years; the longest such spell since 2000 lasted ${fmt(longest / 52.18, 1)} years (to ${lEnd || '–'}).${a.length === 10 && USDM.h10_last !== USDM.last ? ` HUC-10 figures run to ${USDM.h10_last}.` : ''}`;
  const muted = cssv('--muted'), ink = cssv('--ink-2'), grid = 'rgba(125,136,115,.2)';
  // the same window as the other charts, from 2000 at the earliest (the Drought Monitor starts then)
  const range = S.view ? {min: Math.max(S.view.t0, 2000), max: S.view.t1} : {min: 2000, max: nowDec()};
  if(range.max - range.min < 1){ range.min = 2000; range.max = nowDec(); }
  new Chart(cv.getContext('2d'), {type: 'line', data: {datasets: [0, 1, 2, 3, 4].map(k => ({label: 'D' + k + ' ' + DM_NAMES[k], data: USDM.x.map((x, i) => ({x, y: c[k][i]})), borderWidth: 0, pointRadius: 0, fill: 'origin', backgroundColor: hexA(DM_COLORS[k], .85), stepped: true, order: 5 - k}))},
    options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true, plugins: {swsSync: {on: true}, legend: {labels: {color: ink, boxWidth: 10}}, decimation: {enabled: false},
      tooltip: {mode: 'index', intersect: false, callbacks: {title: it => it.length ? USDM.dates[it[0].dataIndex] : '', label: c2 => `${c2.dataset.label}: ${c2.parsed.y.toFixed(1)}%`}}},
      scales: {x: timeAxis(range.min, range.max), y: {afterFit: fitY, min: 0, max: 100, ticks: {color: muted}, grid: {color: grid}, title: {display: true, text: '% of area', color: muted}}}}});
}
function usdmCsv(){
  const a = usdmArea(), sys = S.byId.get(S.sel); if(!a) return;
  const c = USDM.c[a], rows = [['# area', a, USDM.names[a]], ['# U.S. Drought Monitor, percent of area in each category or worse (D0 includes D1-D4); HUC-10 figures computed from the weekly maps'], ['week', 'd0_or_worse', 'd1_or_worse', 'd2_or_worse', 'd3_or_worse', 'd4']];
  USDM.dates.forEach((d, i) => rows.push([d, c[0][i], c[1][i], c[2][i], c[3][i], c[4][i]]));
  downloadCsv(`drought_monitor_${a}${sys ? '_' + sys.id : ''}.csv`, rows);
}

// ---- exports and printing ----------------------------------------------------------------------------------------------------
function listCsv(){
  const rows = [['pws_id', 'system_name', 'candidate', 'system_type', 'mutual_domestic', 'county', 'city', 'population', 'size_class', 'storage_gal', 'supply_wells', 'supply_wells_with_ose_record', 'supply_wells_with_metered_pumping',
    'pumped_af_last_complete_year', 'pumping_year', 'gallons_per_person_per_day', 'pumping_change_pct_last3_vs_prior3', 'pumping_change_basis', 'pumping_checks', 'flagged_meter_readings', 'monitoring', 'supply_wells_with_water_levels', 'nearest_other_well', 'nearest_other_well_source', 'nearest_other_well_mi', 'nearest_other_well_last_reading',
    'chart_well', 'water_level_now', 'level_trend_ft_per_yr', 'trend_category', 'drought_monitor', 'drought_monitor_date', 'monitoring_radius_mi', 'measured_in_or_after']];
  S.rows.forEach(s => { const n = s._nearest ? WL(s._nearest[0]) : null, r = s._ref != null ? WL(s._ref) : null;
    rows.push([s.id, s.name, cands().has(s.id) ? 'yes' : '', TYPE_NAMES[s.type] || s.type, s.mdw ? 'yes' : 'no', s.county, s.city, s.pop, s.size, s.store_gal, s.wells.length, s._nOse, s._nPump,
      s._pumpAf == null ? '' : +s._pumpAf.toFixed(3), s._pumpLast || '', s._gpcd == null ? '' : Math.round(s._gpcd), s._pumpChg == null ? '' : Math.round(s._pumpChg), s._pumpChgWhy, s._pumpFlags.join('; '), s._anoms.length,
      MON_WORD[s._mon], s.own.map(o => WL(o[0]).name).join('; '), n ? n.name : '', n ? n.source : '', n ? +(s._nearest[1] / 1609.344).toFixed(2) : '', n ? n.last : '',
      r ? r.name : '', lvlKey(s) || 'not checked yet', s._trend == null ? '' : s._trend, r ? r.cat : '', s._dm == null ? '' : s._dm < 0 ? 'none' : 'D' + s._dm, droughtDate(), S.f.radius, S.f.since]); });
  downloadCsv('small_water_systems_screening_' + today + '.csv', rows);
}
function matchesCsv(){
  const rows = [['pws_id', 'system_name', 'supply_well_name', 'nmed_source_id', 'latitude', 'longitude', 'nmed_well_depth_ft', 'nmed_static_level_ft', 'nmed_static_level_date',
    'ose_pod', 'match', 'distance_m', 'ose_owner', 'ose_use', 'ose_well_depth_ft', 'screen_top_ft', 'screen_bottom_ft', 'plss_located', 'metered_pumping_years', 'water_level_wells_here', 'your_choice']];
  S.rows.forEach(s => s.wells.forEach(w => { const o = w._ose, ch = choices()[srcKey(s, w)];
    rows.push([s.id, s.name, w.name, w.fid, w.lat, w.lon, w.depth, w.swl, w.swl_date, o ? o.pod : '', o ? o.how : 'none', o ? o.m : '', o ? o.owner : '', o ? o.use : '',
      o ? o.depth : '', o ? o.ptop : '', o ? o.pbot : '', o ? (o.plss ? 'yes' : 'no') : '', o && o.pump ? o.pump.map(p => p[0]).join(' ') : '', w._own.map(i => WL(i).name).join('; '),
      ch ? (ch.pod === null ? 'rejected' : 'accepted ' + ch.pod) : '']); }));
  downloadCsv('small_water_systems_well_matches_' + today + '.csv', rows);
}
function levelsCsv(){
  const sys = S.byId.get(S.sel); if(!sys || S.ref == null || !S.series) return;
  const trig = trigOf(sys.id), st = S.status || {}, w = WL(S.ref), BL = baseline(S.series.slice(0, -1), trig.baseFrom, trig.baseTo), cache = new Map();
  const rows = [['# system', sys.id, sys.name], ['# water-level well', w.name, w.source, w.id], ['# status', st.level, 'latest', st.last ? st.last.last : '', st.last ? +st.last.v.toFixed(2) : ''],
    ['# triggers', `watch > p${trig.pWatch}`, `warning > p${trig.pWarn}`, 'emergency > deepest baseline reading', `water above pump: watch < ${trig.ftWatch} ft, warning < ${trig.ftWarn} ft, emergency < ${trig.ftEmerg} ft`],
    ['# baseline', trig.baseFrom || 'start', trig.baseTo || 'end', trig.dropPumped ? 'pumped readings left out' : 'all readings', BL.seasonal ? 'by time of year (3-month window)' : 'whole record'],
    ['year', 'month', 'depth_to_water_ft_monthly_mean', 'readings', 'normal_low_ft', `p${trig.pWatch}_ft`, `p${trig.pWarn}_ft`, 'deepest_baseline_ft']];
  S.series.forEach(p => { let b = cache.get(p.m); if(!b){ const v = BL.forMonth(p.m); b = v.length >= MIN_BASE ? [pct(v, 1 - trig.pWatch / 100), pct(v, trig.pWatch / 100), pct(v, trig.pWarn / 100), v[v.length - 1]].map(x => +x.toFixed(2)) : ['', '', '', '']; cache.set(p.m, b); }
    rows.push([p.y, p.m, +p.v.toFixed(2), p.n, ...b]); });
  downloadCsv(`water_levels_${sys.id}_${String(w.name).replace(/[^\w.-]+/g, '_')}.csv`, rows);
}
// printing: charts drawn at the width of a letter page (half width for the side-by-side pair)
function beforePrint(){ Object.values(Chart.instances).forEach(c => { const id = c.canvas.id, half = id === 'cmp-canvas' || id === 'k-canvas'; try{ c.resize(half ? 340 : 700, id === 'lv-canvas' ? 290 : 210); }catch(e){} }); }
function afterPrint(){ requestAnimationFrame(resizeCharts); }
function doPrint(){ beforePrint(); setTimeout(() => window.print(), 80); }
window.addEventListener('beforeprint', beforePrint); window.addEventListener('afterprint', afterPrint);

function refresh(){ derive(); S.lvl.clear(); S.lvlGen = (S.lvlGen || 0) + 1; renderList(); renderMapSystems(); renderWellsLayer(); if(S.sel) renderDetail(); }
function applyTheme(t){
  document.documentElement.dataset.theme = t; store.set('swsTheme', t);
  if(S.map){ setTiles(); renderMapSystems(); renderLayers(); if(S.sel) renderDetail(); }
}

// ---- start ----------------------------------------------------------------------------------------------------------------------
// If start-up fails (for example after a browser has kept an older copy of one file, or saved settings an older version wrote),
// the saved list and layout settings are cleared and the page reloads once; if it fails again the error is shown.
const SETTINGS_KEYS = ['swsFilt', 'swsSideW', 'swsPanelW', 'swsSideShut', 'swsPanelShut', 'swsSideTab', 'swsTab', 'swsLegendShut', 'swsSort', 'swsSel', 'swsDmArea', 'swsMapH', 'swsMapHidden'];
function init(){
  try{ startUp(); }
  catch(e){
    console.error('start-up failed', e);
    let retried = false; try{ retried = sessionStorage.getItem('swsRetried') === '1'; }catch(x){}
    if(!retried){ try{ sessionStorage.setItem('swsRetried', '1'); SETTINGS_KEYS.forEach(k => localStorage.removeItem(k)); }catch(x){} location.replace(location.pathname); return; }
    $('panel-head').innerHTML = `<div class="empty"><b>The page could not start.</b><br>${esc(e && e.message || e)}<br><br>Reload with your browser's hard refresh (Ctrl+F5), or <button class="btn small" id="btn-hardreset">clear this tool's saved settings and reload</button>.</div>`;
    const b = $('btn-hardreset'); if(b) b.addEventListener('click', () => { try{ SETTINGS_KEYS.forEach(k => localStorage.removeItem(k)); sessionStorage.removeItem('swsRetried'); }catch(x){} location.replace(location.pathname); });
    return;
  }
  try{ sessionStorage.removeItem('swsRetried'); }catch(x){}
}
function startUp(){
  applyTheme(store.get('swsTheme', window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('theme-toggle').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('help-toggle').addEventListener('click', () => $('help-modal').classList.remove('hidden'));
  $('help-close').addEventListener('click', () => $('help-modal').classList.add('hidden'));
  $('help-modal').addEventListener('click', e => { if(e.target.id === 'help-modal') $('help-modal').classList.add('hidden'); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') $('help-modal').classList.add('hidden'); });
  if(!D || !S.sys.length){ $('panel-head').innerHTML = '<div class="empty"><b>The data file is missing.</b><br>Put <code>data/water-systems.js</code> in this folder; build it with <code>python tools/build_water_systems.py</code>.</div>'; $('pill-data').textContent = 'No data file'; return; }
  $('pill-data').innerHTML = `<b>${S.sys.length.toLocaleString()}</b> public water systems · data ${esc(D.gen)}${D.harvest_through ? ' · meters through ' + D.harvest_through : ''}`;
  applyProjectDecisions();
  if(USDM){ const t = document.querySelector('#panel-tabs .dtab[data-pane="drought"]'); if(t) t.textContent = 'Drought'; }   // the history is switched on
  const fromLink = readHash();
  const redraw = S.redraw = () => { renderList(); renderMapSystems(); try{ history.replaceState(null, '', viewHash()); }catch(e){} };
  const syncControls = () => {
    document.querySelectorAll('#kind button').forEach(x => x.classList.toggle('active', x.dataset.k === S.f.kind));
    $('f-mdw').checked = !!S.f.mdw; $('f-size').value = S.f.size; $('f-type').value = S.f.type; $('f-office').value = S.f.office; $('f-pump').value = S.f.pump; $('f-cand').checked = !!S.f.cand;
    $('f-radius').value = String(S.f.radius); $('f-since').value = String(S.f.since); $('q').value = S.f.q || '';
  };
  const setF = (k, v) => { S.f[k] = v; saveFilters(); redraw(); };
  document.querySelectorAll('#kind button').forEach(b => b.addEventListener('click', () => { S.f.kind = b.dataset.k; syncControls(); saveFilters(); redraw(); }));
  $('f-office').innerHTML = '<option value="">Any NMED office</option>' + [...new Set(S.sys.map(s => s.office).filter(Boolean))].sort().map(o => `<option value="${esc(o)}">NMED ${esc(o)}</option>`).join('');
  [['f-size', 'size'], ['f-type', 'type'], ['f-office', 'office'], ['f-pump', 'pump']].forEach(([id, k]) => $(id).addEventListener('change', e => setF(k, e.target.value)));
  $('f-cand').addEventListener('change', e => setF('cand', e.target.checked));
  $('f-mdw').addEventListener('change', e => setF('mdw', e.target.checked));
  $('f-radius').addEventListener('change', e => { const v = +e.target.value; if(!(v > 0)){ e.target.value = S.f.radius; return; } S.f.radius = Math.min(5, v); e.target.value = S.f.radius; saveFilters(); refresh(); redraw(); });
  $('f-since').max = new Date().getFullYear();
  $('f-since').addEventListener('change', e => { const v = Math.round(+e.target.value); if(!(v >= 1900 && v <= new Date().getFullYear())){ e.target.value = S.f.since; toast('Enter a year from 1900 to ' + new Date().getFullYear()); return; } S.f.since = v; saveFilters(); refresh(); redraw(); });
  const facet = (box, attr, key) => $(box).addEventListener('change', e => { const v = e.target.getAttribute(attr); if(v == null) return; const off = new Set(S.f[key]); e.target.checked ? off.delete(v) : off.add(v); setF(key, [...off]); });
  facet('f-mon', 'data-mon', 'monOff'); facet('f-dm', 'data-dm', 'dmOff'); facet('f-lvl', 'data-lvl', 'lvlOff');
  $('f-clear').addEventListener('click', () => { Object.assign(S.f, {mdw: false, size: '', type: '', office: '', pump: '', cand: false, monOff: [], dmOff: [], lvlOff: []}); syncControls(); saveFilters(); redraw(); });
  let qt = null; $('q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.f.q = e.target.value; redraw(); }, 150); });
  // area
  const h8 = fillAreaOptions();
  ['county', 'huc8', 'huc10'].forEach(k => $('a-' + k).addEventListener('change', e => setArea(e.target.value ? {k, v: e.target.value} : null)));
  $('btn-draw').addEventListener('click', startDraw); $('draw-finish').addEventListener('click', finishDraw); $('draw-cancel').addEventListener('click', endDraw);
  $('a-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if(f) loadBoundary(f).then(() => toast('Area: ' + f.name), err => toast('Could not use ' + f.name + ': ' + (err.message || err))); });
  $('area-now').addEventListener('click', e => { if(e.target.id === 'area-clear') setArea(null); if(e.target.id === 'area-zoom') zoomArea(); });
  $('side-sum').addEventListener('click', e => { if(e.target.id === 'sum-open') setTab('list'); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape' && S.drawing) endDraw(); });
  document.querySelector('#list thead').addEventListener('click', e => { const th = e.target.closest('th'); if(!th) return; const k = th.dataset.k; S.sort = {k, dir: S.sort.k === k ? -S.sort.dir : (k === 'name' ? 1 : -1)}; store.set('swsSort', S.sort); renderList(); });
  const tb = document.querySelector('#list tbody');
  tb.addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if(tr) select(tr.dataset.id); });
  // keyboard: up / down move through the list and open each system; Enter opens the focused one
  tb.addEventListener('keydown', e => {
    const tr = e.target.closest('tr[data-id]'); if(!tr) return;
    if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); select(tr.dataset.id); return; }
    if(e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault(); const n = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
    if(n && n.dataset.id){ select(n.dataset.id, {stay: true}); const m = document.querySelector(`#list tr[data-id="${CSS.escape(n.dataset.id)}"]`); if(m) m.focus(); }
  });
  $('csv-list').addEventListener('click', listCsv); $('csv-matches').addEventListener('click', matchesCsv);
  $('csv-pumpqc').addEventListener('click', () => downloadCsv('small_water_systems_pumping_checks_' + today + '.csv', pumpQcCsv(S.rows)));
  $('dec-save').addEventListener('click', saveDecisions);
  $('dec-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if(f) loadDecisionsFile(f).catch(err => toast('Could not read ' + f.name + ': ' + (err.message || err))); });
  $('btn-link').addEventListener('click', () => { const url = location.href.split('#')[0] + viewHash();
    const ok = () => toast('Link copied: it opens this system with this area and these filters'), fail = () => { window.prompt('Copy this link:', url); };
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, fail); else fail(); });
  $('btn-reset').addEventListener('click', () => {
    endDraw(); S.f = Object.assign(defaultFilters(), {q: ''}); saveFilters(); syncControls();
    ['swsSideW', 'swsPanelW', 'swsLegendShut', 'swsSort'].forEach(k => store.set(k, null)); S.sort = {k: 'name', dir: 1};
    $('side').style.width = ''; $('panel').style.width = ''; shut('side', false); shut('panel', false);
    document.querySelectorAll('input[data-lay]').forEach(i => { i.checked = false; }); $('basemap').value = 'topo'; setTiles();
    prepArea(); syncAreaControls(); drawArea(false); refresh(); renderLayers(); redraw(); toast('Settings reset. Candidates, matches, intake depths and triggers are kept.'); });
  syncControls();
  setupLayout(); buildMap(); derive(); prepArea(); syncAreaControls(); renderList(); renderMapSystems(); renderNoSel();
  const saved = fromLink && S.byId.has(fromLink.id) ? fromLink.id : (!fromLink ? store.get('swsSel', null) : null);
  drawArea(!(saved && S.byId.has(saved)));
  if(saved && S.byId.has(saved)) select(saved); else setTab('list');
  loadDrought(); loadHuc8Names(h8);
  window.addEventListener('hashchange', () => { const h = readHash(); if(!h) return; if(h.filters){ syncControls(); prepArea(); syncAreaControls(); drawArea(false); refresh(); redraw(); } if(S.byId.has(h.id) && h.id !== S.sel) select(h.id); });
}
// read-only handle for tests
window.__sws = {get S(){ return S; }, cands, setCand, status, baseline, monthly, markPumped, select, droughtAt, beforePrint, afterPrint};
init();
})();
