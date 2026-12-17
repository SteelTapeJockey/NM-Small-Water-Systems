/* NM Small Water Systems Drought Tool
   Data: data/water-systems.js (tools/build_water_systems.py): NMED community systems of up to 3,300 people, their supply wells and springs,
   each supply well's OSE well record (within 5 m, or owner and well depth agreeing within 250 m) with screens and metered pumping,
   unconfirmed OSE records nearby, and the wells with water-level readings at each supply well and within 5 mi.
   Live: each water-level well's readings (NM Unified Water Data API) when it is opened; this week's U.S. Drought Monitor map; PRISM
   precipitation (RCC-ACIS). Nothing here needs regular updating except the data file after an OSE meter harvest. */
(function(){
'use strict';
const D = (window.SWS_DATA || {}).systems;
const API = NMW.API_BASES[0] + '/collections';   // the Weaver address; loadRecord falls back to the old Cloud Run address (nm-water-methods.js)
const USDM_URL = 'https://services5.arcgis.com/0OTVzJS4K09zlixn/ArcGIS/rest/services/USDM_current/FeatureServer/0/query';
const DM_COLORS = ['#ffff00', '#fcd37f', '#ffaa00', '#e60000', '#730000'];
const DM_NAMES = ['abnormally dry', 'moderate drought', 'severe drought', 'extreme drought', 'exceptional drought'];
const MIN_BASE = 5;               // readings needed for a normal range
const STALE_MONTHS = 24;          // older latest readings get no current status
const PUMP_FT = 25;               // a reading this far below the usual winter level is taken as pumped
// Triggers: the water-level trend, and how close the water is to the bottom of the well (or to the pump intake, when its depth is
// entered). Starting values from the project lead (Nov 2026), to be set with each system's operator; blank = level not used.
// The proposal itself sets no numbers: it calls for system-specific thresholds developed with the systems.
// Starting values (Nov 30, 2026: warning added at 2 ft/yr and 10%, watch for the bottom moved to 20%). Change them for every system
// on any system's Water levels tab ("Use these for every system"); they are kept in the browser and saved with Your choices.
const TRIG_DEFAULT = {trWatch: 1, trWarn: 2, trCrit: 5, trendYears: 10, btWatch: 20, btWarn: 10, btCrit: 5, baseFrom: null, baseTo: null, dropPumped: true, years: 20};
const TREND_P = NMW.ALPHA_EARLY_WARNING;   // 0.10: a trend counts toward a status only when the Mann-Kendall test puts it at p <= this.
                                   // An early-warning level, kept for the triggers only; maps, tables and summaries elsewhere use 0.05
const THIN_N = 12;                 // a Warning or Critical status from fewer readings than this is marked "few readings" (the level itself is not changed)
// 'notsig': the water is falling faster than a trigger rate, but the Mann-Kendall test can't tell the trend from scatter in the
// readings. It is not called normal (a real decline may be hiding in noisy readings), and not called watch either (it may be noise).
const LEVELS = ['normal', 'notsig', 'watch', 'warning', 'critical'];
const LEVEL_VAR = {normal: '--accent', notsig: '--notsig', watch: '--watch', warning: '--warn', critical: '--crit', none: '--muted'};
const LEVEL_WORD = {normal: 'normal', notsig: 'not significant', watch: 'watch', warning: 'warning', critical: 'critical', old: 'old', nostatus: 'no status'};
// map colours, the same in both themes (the basemaps are light): blues for monitoring, purple for none, so nothing clashes with
// the yellow-to-red of the status levels and the Drought Monitor
const MAPC = {own: '#1d4e89', near: '#78b2e0', gap: '#a23f9c', edge: 'rgba(20,28,20,.55)', ink: '#20291f', other: '#8a9285', old: '#b3b9ae'};
const MON_WORD = {own: 'supply well', near: 'nearby only', gap: 'none'};
// what "none" means for one system: no counted well, and the measured wells that were left out (with why)
function gapTxt(s){
  const r = S.f.radius, y = S.f.since, o = s._recentOut || [];
  if(!o.length) return `no well within ${r} mi measured in or after ${y}`;
  const w = WL(o[0][0]);
  return `no well of a similar depth (or the same unit) within ${r} mi measured in or after ${y}. ${o.length} measured well${o.length === 1 ? ' is' : 's are'} left out: nearest ${w.name}, ${dist(o[0][1])}, ${w.depth ? fmt(w.depth) + ' ft deep' : 'depth unknown'}, last read ${w.last}, ${o[0][2]}${s._depths.length ? ` (supply wells ${[...new Set(s._depths.map(v => Math.round(v)))].sort((a, b) => a - b).map(v => fmt(v)).join(', ')} ft)` : ''}. Widen the depth rule or switch off the unit match in Data Filters to count it`;
}
// the top status level had another name until Nov 30, 2026; settings and links saved before then still work
const levelKeyNow = k => k === 'emer' + 'gency' ? 'critical' : k;

// ---- small helpers -----------------------------------------------------------------------------------------------------------
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = (v, d) => v == null || !isFinite(v) ? '–' : (+v).toLocaleString(undefined, {maximumFractionDigits: d || 0, minimumFractionDigits: d ? Math.min(d, 1) : 0});
const dist = m => m < 160 ? Math.round(m) + ' m' : (m / 1609.344).toFixed(m < 16093 ? 1 : 0) + ' mi';
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const store = {get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }, set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }};
// ---- Spanish. The ES / EN button in the header (or ?lang=es in the address) sets <html lang> and reloads. Sentences that carry
// figures are written in both languages with tx(); every other label is swapped from js/i18n-es.js as it appears on the page (a
// MutationObserver), and the Help from js/i18n-es-help.js. System, well and place names are never touched.
(() => { const q = new URLSearchParams(location.search).get('lang'); if(q === 'es' || q === 'en') store.set('sws-lang', q);
  if(store.get('sws-lang', 'en') === 'es' && window.SWS_ES && window.SWS_ES.t) document.documentElement.lang = 'es'; })();
const I18N = {orig: new WeakMap()};
function esPattern(k){ for(const [re, to] of window.SWS_ES.re || []){ if(re.test(k)) return k.replace(re, to); } return null; }
function esText(raw){
  const E = window.SWS_ES, k = raw.replace(/\s+/g, ' ').trim(); if(!k || !E) return null;
  if(Object.prototype.hasOwnProperty.call(E.t, k)) return E.t[k];
  if(k.includes(' · ')){ let hit = false; const parts = k.split(' · ').map(p => { const v = Object.prototype.hasOwnProperty.call(E.t, p) ? E.t[p] : esPattern(p); if(v != null){ hit = true; return v; } return p; }); if(hit) return parts.join(' · '); }
  return esPattern(k);
}
function esNode(n){ const v = esText(n.nodeValue); if(v == null || v === n.nodeValue.trim()) return; if(!I18N.orig.has(n)) I18N.orig.set(n, n.nodeValue);
  n.nodeValue = n.nodeValue.match(/^\s*/)[0] + v + n.nodeValue.match(/\s*$/)[0]; }
function esAttrs(el){ for(const a of ['title', 'aria-label', 'placeholder']){ const v = el.getAttribute(a); if(v){ const t = esText(v); if(t != null && t !== v) el.setAttribute(a, t); } } }
const ES_SKIP = 'script,style,code,.leaflet-tile-pane,[data-no-i18n]';
function esTree(root){
  if(root.nodeType === 3){ if(root.parentElement && !root.parentElement.closest(ES_SKIP)) esNode(root); return; }
  if(root.nodeType !== 1 || root.closest(ES_SKIP)) return;
  if(root.matches('[title],[aria-label],[placeholder]')) esAttrs(root); root.querySelectorAll('[title],[aria-label],[placeholder]').forEach(esAttrs);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while((n = w.nextNode())){ if(n.parentElement && !n.parentElement.closest(ES_SKIP)) esNode(n); }
}
// the Help: a word typed in its search box keeps only the items that mention it, opening their sections
function helpSearch(q){
  const body = $('help-body'), t = q.trim().toLowerCase(); body.classList.toggle('h-searching', !!t);
  body.querySelectorAll('.h-hide').forEach(e => e.classList.remove('h-hide'));
  const secs = [...body.querySelectorAll('details.hsec')];
  if(!t){ secs.forEach(d => { if(d.dataset.was != null){ d.open = d.dataset.was === '1'; delete d.dataset.was; } }); $('help-nores').hidden = true; return; }
  let any = false;
  secs.forEach(d => { if(d.dataset.was == null) d.dataset.was = d.open ? '1' : '0';
    const items = d.querySelectorAll(':scope > ul > li, :scope > p'), inTitle = d.querySelector('summary').textContent.toLowerCase().includes(t); let hit = 0;
    items.forEach(li => { const m = inTitle || li.textContent.toLowerCase().includes(t); li.classList.toggle('h-hide', !m); if(m) hit++; });
    d.classList.toggle('h-hide', !hit); d.open = !!hit; if(hit) any = true; });
  $('help-nores').hidden = any;
}
// the header's data-date pills show only when they fit whole (any width, either language); the dates are also under ⋯
function fitPills(){
  const pills = ['pill-data', 'pill-dm'].map($).filter(Boolean); pills.forEach(p => p.classList.remove('pill-off'));
  for(const p of pills){ if(p.offsetParent && p.scrollWidth > p.clientWidth + 1) p.classList.add('pill-off'); else break; }
  const dm = $('pill-dm'); if(dm && dm.offsetParent && dm.scrollWidth > dm.clientWidth + 1) dm.classList.add('pill-off');
}
function startSpanish(){
  if(document.documentElement.lang !== 'es') return;
  const E = window.SWS_ES; if(E.helpHtml && $('help-body')){ $('help-body').innerHTML = E.helpHtml; if($('help-title')) $('help-title').textContent = E.helpTitle; }
  document.title = esText(document.title) || document.title;
  esTree(document.body);
  const obs = new MutationObserver(ms => { obs.disconnect();
    for(const m of ms){ if(m.type === 'characterData') esTree(m.target); else if(m.type === 'attributes') esAttrs(m.target); else m.addedNodes.forEach(esTree); }
    obs.observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder']}); });
  obs.observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder']});
}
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
  const span = (max - min) * (narrow ? 2.2 : 1) * (compact() ? 2.2 : 1), step = span <= 12 ? 1 : span <= 30 ? 2 : span <= 70 ? 5 : span <= 140 ? 10 : 20, muted = cssv('--muted');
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
function defaultFilters(){ return {q: '', kind: 'small', mdw: false, size: '', type: '', office: '', pump: '', cand: false, radius: 2, since: 2020, depthTol: 30, unk: false, geo: true, monOff: [], dmOff: [], lvlOff: [], areas: [],
  basemap: 'terrain', lay: {all: false, areas: false, wells: false, dm: false, counties: false, huc8: false, fires: false, whp: false, flood: false, floodmap: false, publands: false, colonias: false, basins: false, regs: false}}; }
function loadFilters(){
  const f = Object.assign(defaultFilters(), store.get('swsFilt', {}) || {}, {q: ''}), d = defaultFilters();
  if(!f.lay || typeof f.lay !== 'object') f.lay = d.lay;
  if(!Array.isArray(f.monOff)) f.monOff = []; if(!Array.isArray(f.dmOff)) f.dmOff = []; if(!Array.isArray(f.lvlOff)) f.lvlOff = [];
  f.lvlOff = f.lvlOff.map(levelKeyNow);   // saved before the top level was renamed
  if(f.gap === true) f.monOff = ['own', 'near'];   // settings saved by earlier versions
  if(f.kind === 'mdw'){ f.kind = 'small'; f.mdw = true; }
  delete f.gap; delete f.county;
  if(!KINDS.includes(f.kind)) f.kind = d.kind;
  if(!(+f.depthTol >= 0)) f.depthTol = d.depthTol;
  f.unk = f.unk === true; f.geo = f.geo !== false;
  if(f.area) f.areas = [f.area]; delete f.area;   // saved when only one area could be chosen
  f.areas = (Array.isArray(f.areas) ? f.areas : []).filter(a => a && a.k && (a.v || Array.isArray(a.rings)));
  f.areas.forEach((a, i) => { if(!a.v && !a.id) a.id = 'a' + i; });
  return f;
}
function saveFilters(){
  const o = Object.assign({}, S.f); delete o.q;
  const big = o.areas.filter(a => a.rings && JSON.stringify(a.rings).length > 250000);
  if(big.length){ o.areas = o.areas.filter(a => !big.includes(a)); if(!S.bigAreaWarned){ S.bigAreaWarned = true; toast('A boundary is too large to remember; it lasts until the page is closed'); } }
  store.set('swsFilt', o);
}
// the view as a link: #<PWS ID>?k=small&mdw=1&r=2&s=2020&z=small&t=C&o=office&p=yes&m=gap&d=none&a=county:35055,huc10:1302020105&cand=1&q=text
function viewHash(){ const f = S.f, p = new URLSearchParams(); p.set('k', f.kind); p.set('r', f.radius); p.set('s', f.since); p.set('dt', f.depthTol); if(f.unk) p.set('u', 1); if(!f.geo) p.set('g0', 1); if(f.mdw) p.set('mdw', 1);
  if(f.size) p.set('z', f.size); if(f.type) p.set('t', f.type); if(f.office) p.set('o', f.office); if(f.pump) p.set('p', f.pump); if(f.cand) p.set('cand', 1);
  if(f.monOff.length) p.set('m', f.monOff.join(',')); if(f.dmOff.length) p.set('d', f.dmOff.join(',')); if(f.lvlOff.length) p.set('l', f.lvlOff.join(','));
  const av = f.areas.filter(a => a.v); if(av.length) p.set('a', av.map(a => a.k + ':' + a.v).join(',')); if(f.q) p.set('q', f.q);
  return '#' + (S.sel ? encodeURIComponent(S.sel) : '') + '?' + p.toString(); }
function readHash(){ const h = location.hash.slice(1); if(!h) return null; const [id, q] = h.split('?'); const out = {id: decodeURIComponent(id || '')};
  if(q){ const p = new URLSearchParams(q), f = S.f, d = defaultFilters();
    f.kind = KINDS.includes(p.get('k')) ? p.get('k') : d.kind; f.mdw = p.get('mdw') === '1' || p.get('k') === 'mdw'; f.radius = Math.min(5, +p.get('r') || 2); f.since = +p.get('s') || 2020; f.depthTol = p.has('dt') && +p.get('dt') >= 0 ? Math.min(100, +p.get('dt')) : d.depthTol; f.unk = p.get('u') === '1'; f.geo = p.get('g0') !== '1';
    f.size = p.get('z') || ''; f.type = p.get('t') || ''; f.office = p.get('o') || ''; f.pump = p.get('p') || ''; f.cand = p.get('cand') === '1'; f.q = p.get('q') || '';
    f.monOff = p.get('m') ? p.get('m').split(',') : (p.get('g') === '1' ? ['own', 'near'] : []); f.dmOff = p.get('d') ? p.get('d').split(',') : []; f.lvlOff = p.get('l') ? p.get('l').split(',').map(levelKeyNow) : [];
    const al = (p.get('a') || '').split(',').map(x => x.split(':')).filter(a => ['county', 'huc8', 'huc10'].includes(a[0]) && a[1]).map(a => ({k: a[0], v: a[1]}));
    const keyset = list => list.filter(a => a.v).map(a => a.k + ':' + a.v).sort().join(',');
    if(!al.length && p.get('c')){ const s = S.sys.find(x => x.county === p.get('c') && x.fips); if(s) al.push({k: 'county', v: s.fips}); }   // older links: c=County
    // a link can't carry drawn or uploaded areas: when its counties and watersheds are the ones already chosen here (this page reloaded),
    // keep the drawn and uploaded ones too; a link to other areas replaces them all
    f.areas = keyset(al) === keyset(f.areas) ? al.concat(f.areas.filter(a => a.rings)) : al;
    out.filters = true; }
  return out; }
const SCOPE_POP = 3300;   // the project's scope: EPA very small and small community systems
const TYPE_NAMES = {C: 'community', NTNC: 'non-transient non-community', NC: 'transient non-community', NP: 'non-public'};
const cands = () => S.cands || (S.cands = new Set(store.get('swsCand', [])));
function setCand(id, on){ const c = cands(); on ? c.add(id) : c.delete(id); store.set('swsCand', [...c]); }
S.sys.forEach(s => { S.byId.set(s.id, s); s.mdw = MDW_RE.test(s.name); });
const WL = i => { const r = S.wl[i], f = D && D.wl_depth_from && D.wl_depth_from[i]; return {i, twins: r[12] || [], source: r[0], id: r[1], name: r[2], lat: r[3], lon: r[4], depth: r[5], n: r[6], first: r[7], last: r[8], slope: r[9], cat: r[10], p: r[11],
  depthFrom: f ? ((D.wl_depth_codes || {})[f] || f) : null, units: wlUnitCodes(i)}; };
// a well's depth in words, with where it came from when not the water-level record itself (see tools/fill_wl_depths.py)
const depthTxt = w => w.depth ? fmt(w.depth) + ' ft deep' + (w.depthFrom ? ' (from the ' + w.depthFrom + ')' : '') : 'depth unknown';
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

// Nearby wells in the same aquifer. Depth stands in for the aquifer: a nearby well counts when its total depth is within depthTol %
// of one of the system's supply-well depths. Where the geologic unit is recorded for both a supply well and the nearby well
// (tools/fill_geology.py: NMBGMR and USGS records), it must also be the same unit, group ("... of X Group") or family
// (data/unit-families.js): a well of similar depth in a different unit doesn't count. A unit never makes up for a different depth.
// A nearby well whose depth can't be found in any source (tools/fill_wl_depths.py looks in five) can't be compared, so it doesn't
// count unless "Count nearby wells of unknown depth" is on (and then not if its unit is known to differ); it is still listed for the
// chart and drawn on the map, marked. When none of the system's supply wells has a known depth, or the depth rule is off (0), the
// unit alone decides where both are known, and every other nearby well counts.
// sys._near = [[wl index, metres, 'unit' (similar depth, same unit) | 'similar' | 'unknown' | 'any'], ...] by distance, the wells
// that count; sys._nearUnk = wells of unknown depth that don't count; sys._nearOut / _nearOutUnit = wells of a different depth /
// of a similar depth but a different unit, within the distance, left out.
const UNIT_FAM = (() => { const m = new Map(); ((window.SWS_DATA || {}).unit_families || []).forEach(f => (f.units || []).forEach(u => m.set(String(u).toUpperCase(), f.name))); return m; })();
const unitCodes = v => String(v || '').split('/').filter(Boolean);
const unitName = c => ((D && D.unit_names) || {})[c] || c;
// what a unit code is compared on: its family, else its group, else its four letters
function unitKey(c){ const l = c.slice(3).toUpperCase(), g = ((D && D.unit_groups) || {})[l] || l; return UNIT_FAM.get(l) || UNIT_FAM.get(g) || g; }
const wlUnitCodes = i => unitCodes(D && D.wl_unit && D.wl_unit[i]);
const unitTxt = codes => codes.map(unitName).join(' / ');
function sysUnitKeys(sys){ const k = new Set(); sys.wells.forEach(w => unitCodes(w.unit).forEach(c => k.add(unitKey(c)))); return k; }
function sysDepths(sys){ return sys.wells.filter(w => w.water !== 'SW').map(w => (w._ose && w._ose.depth) || w.depth || (w._own.length ? S.wl[w._own[0]][5] : null)).filter(v => v > 0); }
function nearByDepth(sys, radM){
  const tol = S.f.depthTol / 100, D = sysDepths(sys), SU = S.f.geo !== false ? sysUnitKeys(sys) : new Set(), byDepth = tol > 0 && D.length > 0;
  sys._depths = D; sys._units = SU; sys._nearOut = 0; sys._nearOutUnit = 0; sys._nearUnk = []; sys._nearUnkIn = 0; sys._near = [];
  sys.near.forEach(o => {
    const nu = SU.size ? wlUnitCodes(o[0]).map(unitKey) : [], unitKnown = nu.length > 0, sameUnit = unitKnown && nu.some(k => SU.has(k));
    const out = () => { if(o[1] <= radM) sys._nearOutUnit++; };
    if(!byDepth){ if(unitKnown && !sameUnit) out(); else sys._near.push([o[0], o[1], sameUnit ? 'unit' : 'any']); return; }
    const d = S.wl[o[0]][5];
    if(!(d > 0)){
      if(unitKnown && !sameUnit) out();
      else if(S.f.unk) sys._near.push([o[0], o[1], 'unknown']);
      else { sys._nearUnk.push([o[0], o[1], 'unknown-out']); if(o[1] <= radM) sys._nearUnkIn++; }
      return; }
    if(!D.some(x => Math.abs(d - x) <= tol * x)){ if(o[1] <= radM) sys._nearOut++; return; }
    if(unitKnown && !sameUnit){ out(); return; }
    sys._near.push([o[0], o[1], sameUnit ? 'unit' : 'similar']); });
}
const nearRank = o => o[2] === 'unit' ? 0 : o[2] === 'similar' ? 1 : 2;   // the best stand-in first: same unit, then similar depth
const DEPTH_WORD = {unit: 'same geologic unit, similar depth', similar: 'similar depth', unknown: 'depth unknown', 'unknown-out': 'depth unknown, not counted', any: ''};
function depthNote(sys){
  if(!sys.near.length) return '';
  const tol = S.f.depthTol, Dp = sys._depths || [], r = S.f.radius, out = [];
  const codes = [...new Set(sys.wells.flatMap(w => unitCodes(w.unit)))], ou = sys._nearOutUnit || 0;
  if(codes.length) out.push(`Supply wells' geologic unit: <b>${esc(unitTxt(codes))}</b>. A nearby well recorded in a different unit doesn't count, even at a similar depth${ou ? ` (${ou} within ${r} mi left out)` : ''}; one in the same unit${UNIT_FAM.size ? ', group or family' : ' or group'} still needs a similar depth.`);
  else if(S.f.geo !== false) out.push('No geologic unit is recorded for these supply wells, so nearby wells are judged by depth.');
  if(tol > 0 && !Dp.length) out.push('None of the supply wells has a recorded depth, so nearby wells of any depth are offered.');
  else if(tol > 0){ const u = sys._nearUnkIn || 0;
    out.push(`By depth: within ${tol}% of a supply well's depth (${[...new Set(Dp.map(v => Math.round(v)))].sort((x, y) => x - y).map(v => fmt(v)).join(', ')} ft)${S.f.unk ? ', or of unknown depth' : ''}.${sys._nearOut ? ` ${sys._nearOut} well${sys._nearOut === 1 ? '' : 's'} of a different depth within ${r} mi ${sys._nearOut === 1 ? 'is' : 'are'} left out.` : ''}${u ? ` ${u} well${u === 1 ? '' : 's'} within ${r} mi ${u === 1 ? 'has' : 'have'} no depth in any source and ${u === 1 ? 'is' : 'are'} not counted (still in the chart list, marked).` : ''}`); }
  return out.length ? `<p class="hint depth-note noprint">${out.join(' ')} <button type="button" class="linkbtn" data-goto="filters">Change in Data Filters</button></p>` : '';
}
// per-system figures for the list
function derive(){
  const radM = S.f.radius * 1609.344, since = S.f.since, cy = new Date().getFullYear();
  S.partialYr = partialYear();
  for(const sys of S.sys){
    let lat = 0, lon = 0; sys.wells.forEach(w => { lat += w.lat; lon += w.lon; }); sys.lat = lat / sys.wells.length; sys.lon = lon / sys.wells.length;
    sys.wells.forEach((w, wi) => { w._ose = oseOf(sys, w); w._own = sys.own.filter(o => o[3] === wi).map(o => o[0]); });
    nearByDepth(sys, radM);
    const ownRecent = sys.own.filter(o => lastYr(o[0]) >= since), nearRecent = sys._near.filter(o => o[1] <= radM && lastYr(o[0]) >= since);
    sys._mon = ownRecent.length ? 'own' : (nearRecent.length ? 'near' : 'gap');
    // measured wells within the distance that don't count (another depth, another unit, or no depth), so "none" can say what is there
    const counted = new Set(sys._near.map(o => o[0])), unk = new Set((sys._nearUnk || []).map(o => o[0])), tol = S.f.depthTol / 100;
    sys._recentOut = sys.near.filter(o => o[1] <= radM && lastYr(o[0]) >= since && !counted.has(o[0])).map(o => { const d = S.wl[o[0]][5];
      return [o[0], o[1], unk.has(o[0]) ? 'depth unknown' : d > 0 && tol > 0 && sys._depths.length && !sys._depths.some(x => Math.abs(d - x) <= tol * x) ? 'another depth' : 'another geologic unit']; });
    sys._nearest = nearRecent.find(o => o[2] === 'unit') || nearRecent.find(o => o[2] === 'similar') || nearRecent[0] || null;   // the same unit, then a similar depth, first
    const rd = ownRecent.length || nearRecent.length ? refDefault(sys) : null;   // the same chart well as Level now and the system page
    sys._ref = rd != null ? rd : (sys.own[0] ? sys.own[0][0] : null);
    sys._trend = sys._ref != null && S.wl[sys._ref][9] != null ? NMW.risingRate(S.wl[sys._ref][9]) : null;   // the API's slope is depth (+ = deeper); shown + = rising
    pumpingOf(sys, cy);
    sys._dm = droughtAt(sys.lat, sys.lon);
  }
  S.pumpRef = new Map();   // statewide pumping figures, worked out when first asked for (they change only when a match is accepted)
}

// The meter harvest's last year is partial unless the harvest ran in a later year. The harvest date is recorded by tools/pumping_qc.py;
// a data file without it has the build date, which is never earlier than the harvest. Not the browser's clock: a harvest run in
// November would otherwise count that year's part-year figures as complete from 1 January on.
function partialYear(){
  const y = D.harvest_through; if(y == null) return null;
  const ran = +String(D.harvest_date || D.gen || '').slice(0, 4);
  return ran > 0 ? (ran <= y ? y : null) : (y >= new Date().getFullYear() ? y : null);
}
// ---- metered pumping ---------------------------------------------------------------------------------------------------------
// Each matched OSE record carries [OSE year, as reported AF, cleaned AF] (tools/pumping_qc.py): "cleaned" leaves out the readings
// the OSE Meter Harvester flags as bad for totals (negative entries, false rollovers, spikes, implausible rates), so the system's
// totals use it. Checks on the totals: years whose figure was corrected, meter anomalies, a last metered year long ago, gallons per
// person per day outside PUMP_CHECK, unusual years (more than oddFactor times, or less than 1/oddFactor of, the system's usual total in
// the years around), and a change computed only where it means something (see pumpChange).
const PUMP_CHECK = {lowGpcd: 20, highGpcd: 1000, staleYears: 3, recentYears: 6, oddFactor: 5};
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
// OSE meters points of diversion, not NMED's supply wells, and a system usually has more PODs than supply wells: a replacement
// well beside the old one, a second POD on the same right, a well NMED never listed. Matching one POD to each supply well
// therefore loses the rest - 460 PODs carrying 6,325 well-years of metered diversions counted for nobody, and 123 systems read
// as having no pumping at all while OSE held figures for them (Cerro Regional is one: its 1940 well RG-28483 has reported every
// year since 2006). A POD is this system's when OSE's own owner field names it, so pumping is summed over every such POD, not
// over one per well. Where two systems' names fit one owner string equally well (two schools, a city and a mobile home park of
// the same name), neither takes it: it stays a candidate and is listed for review, because guessing would move one system's
// water to another. Names are compared on distinctive words only - the words nearly every system shares are dropped.
const OWNER_STOP = new Set(('MDWCA MUTUAL DOMESTIC WATER CONSUMERS CONSUMER ASSOCIATION ASSN AND SEWAGE WORKS MDWA MDWUA INC THE MDWC WUA DWCA SYSTEM SYSTEMS ' +
  'COMMUNITY COMPANY UTILITY UTILITIES CORP CITY TOWN VILLAGE COUNTY ESTATES PARK SUBDIVISION SERVICE SERVICES ASSOC CORPORATION ' +
  'DISTRICT ACRES HOMEOWNERS USERS COOP COOPERATIVE AUTHORITY REGIONAL NEW MEXICO SANITATION').split(' '));
const ownTok = v => { const o = new Set(); (String(v || '').toUpperCase().match(/[A-Z]+/g) || []).forEach(t => { if(t.length > 3 && !OWNER_STOP.has(t)) o.add(t); }); return o; };
// built once per visit from the data file alone (w.ose and w.cand), so a user's accept or reject never changes it
function podIndex(){
  if(S._podIx) return S._podIx;
  const pods = new Map();
  S.sys.forEach(sys => { const st = ownTok(sys.name);
    sys.wells.forEach(w => {
      const see = (o, conf) => { if(!o || !o.pod) return;
        let e = pods.get(o.pod); if(!e){ e = {pod: o.pod, o: o, claims: []}; pods.set(o.pod, e); }
        if((o.pump || []).length > ((e.o.pump || []).length)) e.o = o;
        const ot = ownTok(o.owner); let n = 0; st.forEach(t => { if(ot.has(t)) n++; });
        e.claims.push({sys: sys, score: n, well: w.name, conf: conf}); };
      see(w.ose, true); (w.cand || []).forEach(c => see(c, false));
    }); });
  const extra = new Map(), ties = [];
  pods.forEach(e => {
    if(!(e.o.pump || []).length) return;                 // no meter record: nothing to count
    if(e.claims.some(c => c.conf)) return;               // already counted through a supply well
    const own = e.claims.filter(c => c.score > 0);
    if(!own.length) return;                              // OSE's owner does not name any system here
    let top = 0; own.forEach(c => { if(c.score > top) top = c.score; });
    const best = own.filter(c => c.score === top), ids = [];
    best.forEach(c => { if(ids.indexOf(c.sys.id) < 0) ids.push(c.sys.id); });
    if(ids.length > 1){ const seen = []; best.forEach(c => { if(seen.indexOf(c.sys) < 0) seen.push(c.sys); });
      ties.push({pod: e.pod, owner: e.o.owner, af: (e.o.pump || []).length, sys: seen}); return; }
    const b = best[0];
    if(!extra.has(b.sys.id)) extra.set(b.sys.id, []);
    extra.get(b.sys.id).push(Object.assign({}, e.o, {_how: 'owner', _well: b.well}));
  });
  return (S._podIx = {extra: extra, ties: ties});
}
const podTies = sys => podIndex().ties.filter(t => t.sys.some(x => x.id === sys.id));
// every POD whose diversions count as this system's, deduped, so accepting a candidate for a well never counts it twice
function sysPods(sys){
  const out = [], seen = new Set();
  sys.wells.forEach(w => { const o = w._ose; if(o && !seen.has(o.pod)){ seen.add(o.pod); out.push(Object.assign({}, o, {_how: 'well', _well: w.name})); } });
  (podIndex().extra.get(sys.id) || []).forEach(o => { if(!seen.has(o.pod)){ seen.add(o.pod); out.push(o); } });
  return out;
}
function pumpingOf(sys, cy){
  const byYr = new Map(), repYr = new Map(), meters = new Map(), per = new Map(), anoms = []; let nPump = 0, nOse = 0;
  let nWellPump = 0;
  sys.wells.forEach(w => { const o = w._ose; if(!o) return; nOse++; if((o.pump || []).length) nWellPump++; });
  sysPods(sys).forEach(o => { if(!o.pump) return; nPump++; per.set(o.pod, new Map());
    pumpRows(o).forEach(r => { const v = r.cln != null ? r.cln : (r.rep || 0); byYr.set(r.y, (byYr.get(r.y) || 0) + v); repYr.set(r.y, (repYr.get(r.y) || 0) + (r.rep || 0));
      per.get(o.pod).set(r.y, v); if(!meters.has(r.y)) meters.set(r.y, new Set()); meters.get(r.y).add(o.pod); });
    (o.anom || []).forEach(a => anoms.push({pod: o.pod, well: o._well, t: a[0], y: a[1], d: a[2], af: a[3], x: a[4]})); });
  anoms.sort((a, b) => (b.y || 0) - (a.y || 0));
  sys._nOse = nOse; sys._nPump = nPump; sys._nWellPump = nWellPump; sys._pumpYrs = byYr; sys._pumpRep = repYr; sys._anoms = anoms;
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
// meter added or dropped doesn't read as a change in pumping). Unusual years count like the others and are flagged in the explanation
// (the user's rule, Nov 30: nothing is left out for its amount).
function pumpChange(sys, per, yrs, last, odd){
  sys._pumpChg = null; sys._pumpChgWhy = ''; sys._pumpChgLoose = false; sys._pumpChgOdd = [];
  const oddNote = Y => { const u = Y.filter(y => odd.has(y)); sys._pumpChgOdd = u; return u.length ? `; ⚠ includes the unusual total${u.length === 1 ? '' : 's'} of ${u.join(', ')} (see the checks)` : ''; };
  if(last == null){ return; }
  for(const end of [last, last - 1]) for(const h of [3, 2]){
    const win = Array.from({length: 2 * h}, (_, i) => end - 2 * h + 1 + i);
    if(win.some(y => y === S.partialYr)) continue;
    const pods = [...per.keys()].filter(p => win.every(y => per.get(p).has(y))); if(!pods.length) continue;
    const tot = y => pods.reduce((t, p) => t + per.get(p).get(y), 0), mean = Y => Y.reduce((t, y) => t + tot(y), 0) / Y.length;
    const A = win.slice(0, h), B = win.slice(h), a = mean(A), b = mean(B); if(!(a > 0)) continue;
    sys._pumpChg = (b / a - 1) * 100;
    sys._pumpChgWhy = `mean of ${B[0]}–${B[h - 1]} against ${A[0]}–${A[h - 1]}` + (pods.length < per.size ? `, on the ${pods.length} of ${per.size} meters that reported in every one of those years` : '') + oddNote(win);
    return;
  }
  // failing that, the loosest comparison that still means something: the latest three years against the three before, each meter
  // averaged over the years it has (the partial year left out; unusual years count, flagged), on the meters with a figure in both
  const A = [last - 5, last - 4, last - 3], B = [last - 2, last - 1, last], P = pumpPeriods(sys, A, B);
  if(P.a > 0){ sys._pumpChg = (P.b / P.a - 1) * 100; sys._pumpChgLoose = true;
    sys._pumpChgWhy = `mean of ${B[0]}–${B[2]} against ${A[0]}–${A[2]}, from the years that have figures (${P.why}); less certain than a full record` + oddNote([...A, ...B]); return; }
  sys._pumpChgWhy = `no change: no metered figure in both ${A[0]}–${A[2]} and ${B[0]}–${B[2]}` + (P.kind === 'onlyB' ? ` (figures only in ${B[0]}–${B[2]})` : P.kind === 'onlyA' ? ` (figures only in ${A[0]}–${A[2]})` : '');
}
// Two periods compared as loosely as still makes sense, so that no metered system is left out for a missing year: each meter is
// averaged over the years it has in each period (the partial year left out; unusual years count and are listed), and the meters with a
// figure in both periods are summed. full = every meter reported in every year of both. kind: 'both' | 'onlyA' | 'onlyB' | 'none'.
function pumpPeriods(sys, A, B){
  const skip = y => y === S.partialYr;
  const M = sysPods(sys).filter(o => o && o.pump).map(o => { const m = new Map(); pumpRows(o).forEach(r => { const v = r.cln != null ? r.cln : r.rep; if(v != null && !skip(r.y)) m.set(r.y, v); }); return {pod: o.pod, m}; });
  const yrsIn = (m, Y) => Y.filter(y => m.m.has(y)), mean = (m, Y) => { const ys = yrsIn(m, Y); return ys.reduce((t, y) => t + m.m.get(y), 0) / ys.length; };
  const both = M.filter(m => yrsIn(m, A).length && yrsIn(m, B).length);
  const out = {meters: both.length, of: M.length, skipped: [...A, ...B].filter(skip)};
  if(!both.length){ out.kind = M.some(m => yrsIn(m, A).length) ? 'onlyA' : M.some(m => yrsIn(m, B).length) ? 'onlyB' : 'none'; out.why = ''; return out; }
  out.kind = 'both'; out.a = both.reduce((t, m) => t + mean(m, A), 0); out.b = both.reduce((t, m) => t + mean(m, B), 0);
  out.yA = new Set(both.flatMap(m => yrsIn(m, A))).size; out.yB = new Set(both.flatMap(m => yrsIn(m, B))).size;
  out.full = both.length === M.length && both.every(m => yrsIn(m, A).length === A.length && yrsIn(m, B).length === B.length);
  const bits = [];
  if(out.yA < A.length || out.yB < B.length || both.some(m => yrsIn(m, A).length < A.length || yrsIn(m, B).length < B.length)) bits.push(`years with figures: ${out.yA} of ${A.length} and ${out.yB} of ${B.length}`);
  if(both.length < M.length) bits.push(`${both.length} of ${M.length} meters`);
  if(out.skipped.length) bits.push(`left out: ${out.skipped.join(', ')} (partial year)`);
  const oddIn = [...A, ...B].filter(y => sys._pumpOdd && sys._pumpOdd.has(y) && both.some(m => m.m.has(y))); out.odd = oddIn;
  if(oddIn.length) bits.push(`⚠ unusual total${oddIn.length === 1 ? '' : 's'} counted: ${oddIn.join(', ')}`);
  out.why = bits.join('; ') || 'every year on every meter';
  return out;
}

// ---- Drought Monitor (current week) ----------------------------------------------------------------------------------------
async function loadDrought(){
  try{
    const p = new URLSearchParams({where: '1=1', geometry: '-109.1,31.3,-103,37.1', geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: 'DM,MapDate,ValidStart', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.01', geometryPrecision: '3', f: 'json'});
    const j = await (await fetchT(USDM_URL + '?' + p, null, 30000)).json(); if(j.error) throw new Error(j.error.message || 'error');
    S.drought = (j.features || []).map(f => { const rings = (f.geometry && f.geometry.rings) || []; return {dm: f.attributes.DM, date: f.attributes.MapDate || f.attributes.ValidStart, rings, bb: rings.map(bbox)}; });
    const dt = droughtDate(); $('pill-dm').innerHTML = 'Drought Monitor: <b>' + esc(dt || 'loaded') + '</b>'; menuNote();
  }catch(e){ console.warn('drought monitor', e); S.droughtErr = String(e.message || e); $('pill-dm').textContent = 'Drought Monitor: not reachable'; menuNote(); }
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
  {k: 'wells', t: 'Supply wells', title: 'Supply wells and springs (NMED)'},
  {k: 'ose', t: 'OSE matched', title: 'Supply wells matched to an OSE well record'},
  {k: 'metered', t: 'Metered', title: 'OSE records with metered pumping in the system\'s name (a system can have more than it has supply wells)'},
  {k: 'pump', t: 'Pumped AF', title: 'Metered pumping in the last complete OSE year, acre-feet, matched wells only'},
  {k: 'chg', t: 'Pump chg', title: 'Pumping, mean of the last 3 complete years against the 3 before'},
  {k: 'mon', t: 'Monitoring', title: 'Supply well: one of the system\'s supply wells has water-level readings. Otherwise the distance to the nearest other well measured in or after the chosen year. None: no such well within the chosen distance.'},
  {k: 'lvl', t: 'Level now', title: 'Water-level status at the system\'s chart well with its own triggers (normal, not significant, watch, warning, critical); "not significant" when the water is falling faster than a trigger rate but the trend cannot be told from scatter in the readings; "old" when the latest reading is more than two years old. The small note under it says whether the reading is from the system\'s own supply well or from a nearby well (and how far), and how many readings stand behind a warning or critical status that rests on few. Worked out live, a few systems at a time, for the systems listed.'},
  {k: 'trend', t: 'Level ft/yr', title: 'Long-term water-level trend at the chart well (a monitored supply well, else the nearest nearby well), whole record, Mann-Kendall / Sen slope from the API; positive = water level rising, negative = falling'},
  {k: 'dm', t: 'Drought', title: 'U.S. Drought Monitor category at the system this week'}
];
function sortVal(s, k){
  switch(k){
    case 'name': return s.name.toLowerCase(); case 'pop': return s.pop; case 'wells': return s.wells.length; case 'ose': return s._nOse; case 'metered': return s._nPump;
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
// what the Systems tab, its CSVs and the Summary show: the selected system alone (even if the filters would not list it), else every
// system listed. The map keeps every system listed, so another can be picked there.
const listRows = () => { const s = S.sel && S.byId.get(S.sel); return s ? [s] : S.rows; };
const KIND_NOTE = {small: 'Community systems serving up to 3,300 people (EPA very small and small): the project\'s scope.', all: 'Every public water system in NMED\'s source layers, all types and sizes.'};
function renderFacets(){
  const mc = {own: 0, near: 0, gap: 0}, dc = {none: 0, 0: 0, 1: 0, 2: 0, 3: 0, 4: 0};
  S.sys.forEach(s => { if(passes(s, 'mon')) mc[s._mon]++; if(passes(s, 'dm')){ const k = dmKey(s); if(k != null) dc[k]++; } });
  const f = S.f, row = (attr, k, label, n) => `<label class="chk"><input type="checkbox" ${attr}="${k}" ${f[{'data-mon': 'monOff', 'data-dm': 'dmOff', 'data-lvl': 'lvlOff'}[attr]].includes(k) ? '' : 'checked'}>${label}<span class="cnt">${n.toLocaleString()}</span></label>`;
  $('f-mon').innerHTML = row('data-mon', 'own', '<span class="tag own">supply well</span><span class="lbl">a supply well is measured</span>', mc.own)
    + row('data-mon', 'near', `<span class="tag near">nearby only</span><span class="lbl">a well within ${f.radius} mi</span>`, mc.near)
    + row('data-mon', 'gap', '<span class="tag gap">none</span><span class="lbl">no well that counts</span>', mc.gap);
  $('f-dm').innerHTML = !S.drought ? `<p class="hint">${S.droughtErr ? 'The Drought Monitor could not be reached.' : 'Loading this week\'s map…'}</p>`
    : row('data-dm', 'none', '<span class="dm none">none</span><span class="lbl">not dry</span>', dc.none) + [0, 1, 2, 3, 4].map(k => row('data-dm', String(k), dmChip(k) + `<span class="lbl">${DM_NAMES[k]}</span>`, dc[k])).join('');
  const lc = {critical: 0, warning: 0, watch: 0, notsig: 0, normal: 0, old: 0, nostatus: 0}; let pend = 0;
  S.sys.forEach(s => { if(!passes(s, 'lvl')) return; const k = lvlKey(s); if(k == null) pend++; else lc[k]++; });
  $('f-lvl').innerHTML = LVL_KEYS.map(([k, label]) => row('data-lvl', k, label, lc[k])).join('') + (pend ? `<p class="hint">Checking ${pend.toLocaleString()} more…</p>` : '');
  const nF = [f.mdw, f.size, f.type, f.office, f.pump, f.cand, f.monOff.length, f.dmOff.length, f.lvlOff.length].filter(Boolean).length;
  $('filt-badge').textContent = nF ? '(' + nF + ')' : ''; $('mnav-filt').textContent = nF ? '(' + nF + ')' : '';
  $('kind-note').textContent = f.kind === 'tm' ? (TM.size ? `The project's own monitoring network: ${TM.size} system${TM.size === 1 ? '' : 's'}, listed in data/thornburg-network.js.` : 'The project\'s own monitoring network. No systems have been added yet; list their PWS IDs in data/thornburg-network.js.') : KIND_NOTE[f.kind];
}
const LVL_ORDER = {critical: 5, warning: 4, watch: 3, notsig: 2, normal: 1, old: 0, nostatus: -1};
const LVL_KEYS = [['critical', '<span class="lv critical">critical</span>'], ['warning', '<span class="lv warning">warning</span>'], ['watch', '<span class="lv watch">watch</span>'], ['notsig', '<span class="lv notsig">not significant</span><span class="lbl">falling, trend unclear</span>'],
  ['normal', '<span class="lv normal">normal</span>'], ['old', '<span class="lv old">old</span><span class="lbl">no reading in two years</span>'], ['nostatus', '<span class="lv nostatus">–</span><span class="lbl">no well, or too few readings</span>']];
function lvlResult(st, i){ return st.stale ? {level: 'old', last: st.last && st.last.last, i} : {level: st.level === 'none' ? 'nostatus' : st.level, last: st.last && st.last.last, i, rank: st.rank, thin: !!st.thin, n: st.trend ? st.trend.n : null}; }
function lvlKey(s){ const r = S.lvl.get(s.id); if(!r) return null; return r.level === 'pending' ? null : r.level === 'error' ? 'nostatus' : r.level; }
function lvlCell(s){
  const r = S.lvl.get(s.id); if(!r || r.level === 'pending') return '<span class="lv pend" title="Checking…">…</span>';
  if(r.level === 'error') return `<span class="lv nostatus" title="Could not load the readings: ${esc(r.err)}">?</span>`;
  if(r.level === 'nostatus') return `<span class="lv nostatus" title="${r.i == null ? 'No well with water-level readings' : 'Too few readings for a status'}">–</span>`;
  const w = r.i != null ? WL(r.i) : null, src = lvSource(s, r.i), why = w ? `${w.name}, latest reading ${r.last || w.last}` : '';
  return `<span class="lv ${r.level}" title="${esc(why + (src ? '. ' + src.note : '') + (r.thin ? `. Few readings: ${r.n} behind this rate` : ''))}">${LEVEL_WORD[r.level] || r.level}</span>${(src && r.level !== 'old') || r.thin ? `<small class="lvsrc${src && src.unk ? ' unk' : ''}">${src && r.level !== 'old' ? esc(src.t) : ''}${src && r.level !== 'old' && r.thin ? ' · ' : ''}${r.thin ? r.n + ' readings' : ''}</small>` : ''}`;
}
// where a status comes from: one of the system's own supply wells, or a nearby well (and how far; and whether its depth could be
// compared, which needs a recorded depth for at least one supply well)
function lvSource(s, i){
  if(i == null) return null;
  const ow = s.own.find(o => o[0] === i);
  if(ow){ const dd = ownDepthDiff(s, ow);
    return dd ? {t: 'own well, depth differs', unk: true, note: `One of the system's own supply wells (${tieTxt(ow)}), but the water-level record says ${fmt(dd.wl)} ft deep and the supply well's record ${fmt(dd.sup)} ft: ${String(ow[2]).startsWith('NMBGMR lists') ? 'one of the two records is likely wrong' : 'check that they are the same well'}`}
      : {t: 'own well', note: 'One of the system\'s own supply wells'}; }
  const o = s.near.find(x => x[0] === i), e = (s._near || []).find(x => x[0] === i);
  const why = !(s._depths || []).length ? 'None of the supply wells has a recorded depth, so the depth of this well could not be compared'
    : !(S.f.depthTol > 0) ? 'Depth is not compared (the depth rule in Data Filters is set to any depth)'
    : e && e[2] === 'unknown' ? 'This well\'s depth is not known ("Count nearby wells of unknown depth" is on in Data Filters), so it could not be compared' : '';
  return {t: 'nearby' + (o ? ' ' + dist(o[1]) : '') + (why ? ', depth ?' : ''), unk: !!why,
    note: 'A nearby well, not one of the system\'s own supply wells' + (why ? '. ' + why : '')};
}
// a water-level well tied to a supply well by location (within 5 m) or OSE well ID, whose recorded depth is far from the supply well's
// (more than the depth rule in Data Filters, 30% unless changed): it may be another well at the same spot, or one record is wrong
// how a water-level well is tied to a supply well: by NMBGMR listing it under the system's PWS ID, by OSE well ID, or by place
function tieTxt(ow){ const h = String(ow && ow[2] || ''); return h.startsWith('NMBGMR lists') ? 'listed by NMBGMR under this system\'s ID' : h.startsWith('OSE well ID') ? 'tied to it by ' + h : 'tied to it by location'; }
function ownDepthDiff(s, ow){
  const w = s.wells[ow[3]], sup = w && ((w._ose && w._ose.depth) || w.depth), wl = S.wl[ow[0]][5], tol = (S.f.depthTol > 0 ? S.f.depthTol : 30) / 100;
  return sup > 0 && wl > 0 && Math.abs(wl - sup) > tol * sup ? {sup, wl} : null;
}
// what the system page would show with its default chart well and this system's triggers
async function levelNow(sys){
  const i = refDefault(sys); if(i == null) return {level: 'nostatus', i: null};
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
function scheduleLvl(){ if(S.lvlT) return; S.lvlT = setTimeout(() => { S.lvlT = null; if(S.sort.k === 'lvl' || S.f.lvlOff.length) renderList(); else { updateLvlCells(); renderFacets(); scheduleSummary(); } }, 500); }
function updateLvlCells(){ document.querySelectorAll('#list tbody tr[data-id]').forEach(tr => { const s = S.byId.get(tr.dataset.id), td = tr.querySelector('td.lvlc'); if(s && td) td.innerHTML = lvlCell(s); }); 
  if(S.sel && $('next-steps') && !S._nsT) S._nsT = requestAnimationFrame(() => { S._nsT = 0; renderNextSteps(); });
}
function monCell(s){
  if(s._mon === 'own') return '<span class="tag own" title="One of the system\'s supply wells has water-level readings">supply well</span>';
  if(s._nearest){ const w = WL(s._nearest[0]); return `<span title="No supply well measured. Nearest other well measured in or after ${S.f.since}${s._nearest[2] === 'unit' ? ' in the same geologic unit' : s._nearest[2] === 'similar' ? ' of a similar depth' : s._nearest[2] === 'unknown' ? ' (its depth is unknown)' : ''}: ${esc(w.name)} (${esc(w.source)})${w.depth ? ', ' + fmt(w.depth) + ' ft deep' : ''}, last reading ${esc(w.last)}"><span class="tag near">${dist(s._nearest[1])}</span> <small class="yr">${w.last.slice(0, 4)}</small></span>`; }
  const o = s._recentOut || [];
  return `<span class="tag gap" title="${esc(gapTxt(s).replace(/^n/, 'N'))}">none</span>${o.length ? `<small class="yr" title="${esc(gapTxt(s))}">${o.length} other</small>` : ''}`;
}
function renderList(){
  const {k, dir} = S.sort;
  document.querySelector('#list thead').innerHTML = '<tr>' + COLS.map(c => `<th data-k="${c.k}" title="${esc(c.title)}" class="${c.k === k ? 'sorted' : ''}">${c.t}${c.k === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr>';
  const rows = filtered().sort((a, b) => { const x = sortVal(a, k), y = sortVal(b, k); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.name.localeCompare(b.name); });
  S.rows = rows;
  const shown = listRows(), one = S.sel && S.byId.get(S.sel);
  document.querySelector('#list tbody').innerHTML = shown.map(s => { const tr = s._trend, chg = s._pumpChg == null ? null : Math.round(s._pumpChg);
    return `<tr data-id="${esc(s.id)}" tabindex="0" class="${S.sel === s.id ? 'cur' : ''}">
      <td class="nm">${cands().has(s.id) ? '<span class="star" title="Candidate">★</span> ' : ''}${esc(s.name)}<small>${esc(s.county)} · ${s.size}${s.type !== 'C' ? ' · ' + (TYPE_NAMES[s.type] || s.type) : ''}${s.mdw && !S.f.mdw ? ' · mutual domestic' : ''}${TM.has(s.id) && S.f.kind !== 'tm' ? ' · Thornburg Monitoring' : ''}</small></td>
      <td>${fmt(s.pop)}</td>
      <td title="${s.wells.length} supply wells and springs (NMED)">${s.wells.length}</td><td title="${s._nOse} of ${s.wells.length} matched to an OSE well record">${s._nOse}</td><td title="${s._nPump} OSE ${s._nPump === 1 ? 'record' : 'records'} with metered pumping in this system's name${s._nWellPump < s._nPump ? ' (' + s._nWellPump + ' matched to a supply well NMED lists)' : ''}">${s._nPump}</td>
      <td title="${s._pumpLast ? esc(['OSE year ' + s._pumpLast + ', ' + s._nPump + ' metered OSE ' + (s._nPump === 1 ? 'record' : 'records') + '; flagged meter readings left out', ...s._pumpFlags].join('\n')) : 'No metered pumping found'}">${s._pumpAf == null ? '–' : `${s._pumpFlags.length ? '<span class="pflag" aria-label="pumping data checks">⚠</span> ' : ''}${fmt(s._pumpAf, s._pumpAf < 10 ? 1 : 0)} <small class="yr${s._pumpLast < new Date().getFullYear() - PUMP_CHECK.staleYears ? ' old' : ''}">${s._pumpLast}</small>`}</td>
      <td class="${chg > 10 ? 'up' : chg < -10 ? 'down' : ''}" title="${esc(s._pumpChgWhy)}">${s._pumpChgOdd && s._pumpChgOdd.length && chg != null ? '<span class="pflag" aria-label="includes an unusual year">⚠</span> ' : ''}${chg == null ? '–' : (chg > 0 ? '+' : '') + fmt(chg || 0) + '%'}</td>
      <td>${monCell(s)}</td>
      <td class="lvlc">${lvlCell(s)}</td>
      <td class="${tr > 0.5 ? 'up' : tr < -0.5 ? 'down' : ''}" title="${s._ref != null ? 'Chart well ' + esc(WL(s._ref).name) + (WL(s._ref).cat ? ', ' + esc(WL(s._ref).cat) : '') : 'No well with readings'}">${tr == null ? '–' : (tr > 0 ? '+' : '') + fmt(tr, 2)}</td>
      <td>${dmChip(s._dm)}</td></tr>`; }).join('') || `<tr><td colspan="${COLS.length}" class="list-empty">${S.f.kind === 'tm' && !TM.size ? '<b>The Thornburg Monitoring network has no systems yet.</b><br>They will be listed here once their PWS IDs are added to <code>data/thornburg-network.js</code>.' : S.f.areas.length && !S.areaReady ? 'Loading the area…' : 'No systems match this area and these filters.'}</td></tr>`;
  const gap = rows.filter(s => s._mon === 'gap').length, own = rows.filter(s => s._mon === 'own').length;
  const clearBtn = `<button type="button" class="btn small sel-clear" data-unsel="1" title="Close ${esc(one ? one.name : '')} and show every system listed">✕ Clear selection: show all ${rows.length.toLocaleString()} system${rows.length === 1 ? '' : 's'}</button>`;
  $('cand-n').textContent = cands().size ? '(' + cands().size + ')' : '';
  $('count').innerHTML = one ? `<span>Showing only the selected system, <b class="sel-name">${esc(one.name)}</b>.</span>${clearBtn}` : `<span><b>${rows.length.toLocaleString()}</b> system${rows.length === 1 ? "" : "s"} · <b>${rows.reduce((t, s) => t + s.pop, 0).toLocaleString()}</b> people</span>
    <span title="Monitoring: wells within ${S.f.radius} mi measured in or after ${S.f.since}"><span class="tag own">supply well</span> ${own} · <span class="tag near">nearby only</span> ${rows.length - own - gap} · <span class="tag gap">none</span> ${gap}</span>`;
  $('list-badge').textContent = '(' + shown.length.toLocaleString() + ')'; $('mnav-n').textContent = '(' + shown.length.toLocaleString() + ')';
  $('count').classList.toggle('sel-only', !!one);
  const al = S.f.areas;
  $('side-sum').innerHTML = `<span><b>${rows.length.toLocaleString()}</b> system${rows.length === 1 ? '' : 's'} · <b>${rows.reduce((t, s) => t + s.pop, 0).toLocaleString()}</b> people${al.length ? ' · ' + esc(areasName(al)) : ''}</span><span class="spacer"></span><button type="button" class="linkbtn" id="sum-reset" title="All of New Mexico, small community systems, no filters (the map and your candidates, matches and triggers are kept)">Reset area &amp; filters</button><button type="button" class="linkbtn" id="sum-open">Show the list ›</button>`;
  renderFacets(); queueLevels(); scheduleSummary();
}

// ---- map ----------------------------------------------------------------------------------------------------------------------------
// Basemaps as in the Groundwater Chemistry Explorer: light gray switches to dark gray in the dark theme.
// Esri's Topographic and Street tiles have public-land shading painted into the tiles themselves, which means it cannot be
// switched off from here. Terrain is the same relief and labels with no land shading, so it is the default and anything to do
// with land ownership comes from the Public lands layer, which can be switched off like every other layer. A basemap may be a
// list, drawn in order: Terrain carries no labels of its own, so a reference overlay goes on top of it.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const BASEMAPS = {
  light: ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  dark: ESRI + 'Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  terrain: [ESRI + 'Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
  topo: ESRI + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  imagery: ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}'
};
const BASEMAP_MAXZOOM = {terrain: 19, topo: 19, imagery: 19, light: 19, dark: 19};   // every one of these is cached well past 19
// Public lands, by the agency that manages the surface (BLM's national Surface Management Agency service, pre-drawn tiles).
const SMA_URL = 'https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_Cached_without_PriUnk/MapServer';
// the agencies it draws in New Mexico, with the colours it draws them in, read from its own legend
const SMA_KEY = [['BLM', 'Bureau of Land Management', 'Oficina de Administración de Tierras', [254, 230, 121]],
  ['USFS', 'US Forest Service', 'Servicio Forestal de EE. UU.', [204, 235, 197]],
  ['NPS', 'National Park Service', 'Servicio de Parques Nacionales', [202, 189, 220]],
  ['BIA', 'Bureau of Indian Affairs (tribal land)', 'Oficina de Asuntos Indígenas (tierra tribal)', [253, 180, 108]],
  ['USFW', 'US Fish and Wildlife', 'Servicio de Pesca y Vida Silvestre', [127, 204, 167]],
  ['USBR', 'Bureau of Reclamation', 'Oficina de Reclamación', [255, 255, 179]],
  ['DOD', 'Department of Defense', 'Departamento de Defensa', [251, 180, 206]],
  ['OTHER', 'Other federal', 'Otra federal', [228, 196, 159]],
  ['STATE', 'State', 'Estatal', [179, 227, 238]],
  ['LOCAL', 'Local', 'Local', [143, 181, 190]],
  ['PVT', 'Private', 'Privada', null]];
// PRISM normals on the map. PRISM itself publishes grids to download rather than a map service, so these come from the
// services that host them, and the two variables sit on different periods for a reason:
//  - Precipitation: the current 1991-2020 normals (version M4), from Portland State's copy for the USDA-NRCS National Water
//    and Climate Center. It answers a point, but draws as a grey stretch across the whole CONUS range by default, so a
//    rendering rule stretches it over the range New Mexico actually covers and colours it.
//  - Temperature: still the 1981-2010 normals from NM EMNRD through UNM's EDAC. Every 1991-2020 temperature service that can
//    be reached is tiles-only and cannot answer a click, and the value under the pointer is the point of these layers.
// Each label says which period it is, so the two are not read as one.
const PRISM_MAP_URL = 'https://edacarc20.unm.edu/arcgis/rest/services/NMEMNRD/Climate_30yearData/MapServer';
const PRISM_PPT_URL = 'https://basins.geog.pdx.edu/arcgis/rest/services/BAGIS_PRISM_1991_2020/Prism_Precipitation_annual/ImageServer';
// stretched over 6 to 40 inches, which is about what New Mexico runs, then coloured; an explicit ColorRamp is ignored by
// this service, a named one is not
const PRISM_PPT_RULE = JSON.stringify({rasterFunction: 'Colormap', rasterFunctionArguments: {ColorrampName: 'Blue Bright',
  Raster: {rasterFunction: 'Stretch', rasterFunctionArguments: {StretchType: 5, Min: 0, Max: 255, Statistics: [[6, 40, 0, 0]], DRA: false, UseGamma: false}}}});
const PRISM_PPT_RAMP = [[205, 205, 255], [186, 177, 253], [167, 150, 250], [144, 123, 245], [126, 99, 243], [102, 77, 238], [81, 51, 235], [51, 31, 230], [0, 0, 225]];
const PRISM_TMP_RAMP = [[36, 145, 199], [128, 180, 171], [191, 211, 137], [250, 250, 99], [253, 180, 69], [247, 110, 39], [232, 18, 18]];
const smaName = code => { const r = SMA_KEY.find(x => x[0] === String(code || '').toUpperCase()); return r ? tx(r[1], r[2]) : (code || ''); };
const COUNTY_URL = 'https://services3.arcgis.com/btGPJYeJkAc5Bpuh/ArcGIS/rest/services/Counties/FeatureServer/0/query?where=GEOID+LIKE+%2735%25%27&outFields=NAME,GEOID&outSR=4326&f=geojson&geometryPrecision=4';
const HUC8_URL = "https://hydrowfs.nationalmap.gov/arcgis/rest/services/wbd/MapServer/4/query?where=states+LIKE+'%25NM%25'&outFields=huc8,name,states&outSR=4326&f=geojson&geometryPrecision=4";
// ---- the area: one county, HUC-8, HUC-10, drawn area or uploaded boundary at a time ----------------------------------------
// Counties and watersheds are matched by where the system is (the middle of its supply wells, placed by the build script);
// drawn and uploaded areas by a point-in-polygon test of the same point.
const WBD = 'https://hydrowfs.nationalmap.gov/arcgis/rest/services/wbd/MapServer/';
// Hazard layers read live from the agencies that publish them: FEMA flood zones and the Forest Service's wildfire hazard.
const NFHL_URL = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer';
const WHP_URL = 'https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/USFS_EDW_RMRS_WRC_WildfireHazardPotential/ImageServer';
// FEMA publishes each layer with a scale window and stops drawing outside it: the flood zones vanish when you zoom out
// past 1:36,112, and the "where FEMA has mapped" layer vanishes when you zoom IN past 1:72,225. We want both at every zoom,
// so each tile is asked for at a dpi that puts the scale FEMA computes inside its own window. The data and FEMA's own
// symbology are unchanged; only the scale it thinks it is drawing at moves. (dynamicLayers is accepted by this service but
// it still enforces the source layer's range, so that route does not work.)
const NFHL_SCALE = {zones: {min: 36111.909643, max: 0}, mapped: {min: 0, max: 72225}};
// The five classes the wildfire service publishes, with the colours it draws them in (read from its own legend). A sampled
// point is named by matching its colour, so the class is the service's own and not a guess at where its breaks fall.
const WHP_CLASSES = [['Very Low', 'Muy bajo', [56, 168, 0]], ['Low', 'Bajo', [209, 255, 115]], ['Moderate', 'Moderado', [255, 255, 0]],
  ['High', 'Alto', [255, 170, 0]], ['Very High', 'Muy alto', [255, 0, 0]]];
// FEMA's own legend colours for the flood zones, so the key matches the tiles on the map
const FLD_KEY = [['rgba(0,229,255,.55)', '1% annual chance (high risk)', '1% de probabilidad anual (riesgo alto)'],
  ['rgba(255,129,0,.55)', '0.2% annual chance, or reduced by a levee', '0.2% de probabilidad anual, o reducido por un dique'],
  ['rgba(242,229,116,.55)', 'Undetermined, or at risk behind a levee', 'Sin determinar, o en riesgo detrás de un dique'],
  ['rgba(129,129,129,.55)', 'Future conditions 1% annual chance', '1% de probabilidad anual en condiciones futuras']];
// What a FEMA zone letter means, in plain words
function fldZoneTxt(z){
  const k = String(z || '').toUpperCase();
  if(/^(A|AE|AH|AO|AR|A99|A\d*)$/.test(k)) return tx('A 1% chance of flooding in any year (the 100-year floodplain). Flood insurance is required for a federally backed mortgage.',
    'Un 1% de probabilidad de inundación en cualquier año (la llanura de inundación de 100 años). Se exige seguro contra inundaciones para una hipoteca con respaldo federal.');
  if(/^(V|VE|V\d*)$/.test(k)) return tx('A 1% chance of flooding in any year, with wave action.', 'Un 1% de probabilidad de inundación en cualquier año, con oleaje.');
  if(k === 'X' || k === 'B' || k === 'C') return tx('Outside the 1% chance floodplain. Some X areas still have a 0.2% chance in any year (the 500-year floodplain).',
    'Fuera de la llanura del 1% de probabilidad. Algunas áreas X aún tienen un 0.2% de probabilidad en cualquier año (la llanura de 500 años).');
  if(k === 'D') return tx('Flood hazard here has not been studied. That is not the same as low risk.', 'El peligro de inundación aquí no se ha estudiado. Eso no es lo mismo que riesgo bajo.');
  return '';
}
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
// The Area Filter holds any number of areas (counties, watersheds, drawn areas, boundary files); a system in any of them is listed.
function areaKey(a){ return a.k + ':' + (a.v || a.id); }
function areasName(list){ const n = list.map(areaName); return n.length < 3 ? n.join(' and ') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; }
function prepArea(){ S.areaPolys = S.f.areas.filter(a => a.rings).map(a => a.rings.map(r => ({r, b: bbox(r)}))); S.areaReady = true; }
function inPolys(s, polys){ let c = false; for(const {r, b} of polys) if(s.lon >= b[0] && s.lon <= b[2] && s.lat >= b[1] && s.lat <= b[3] && pointInRing(s.lon, s.lat, r)) c = !c; return c; }
function inArea(s){
  const list = S.f.areas; if(!list.length) return true;
  for(const a of list){
    if(a.k === 'county' && s.fips === a.v) return true;
    if(a.k === 'huc8' && (s.huc10 || '').startsWith(a.v)) return true;
    if(a.k === 'huc10' && s.huc10 === a.v) return true;
  }
  return (S.areaPolys || []).some(p => inPolys(s, p));
}
function setAreas(list, zoom){
  S.f.areas = list; prepArea(); saveFilters(); syncAreaControls(); if(S.redraw) S.redraw(); drawArea(zoom !== false);
}
function addArea(a){ if(!a.v) a.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); setAreas(S.f.areas.concat([a])); }
function removeArea(key){ setAreas(S.f.areas.filter(a => areaKey(a) !== key), false); }
function syncAreaControls(){
  const list = S.f.areas, on = new Set(list.map(areaKey));
  ['county', 'huc8', 'huc10'].forEach(k => { const sel = $('a-' + k); sel.value = '';
    [...sel.options].forEach(o => { if(!o.value) return; const t = o.dataset.t || (o.dataset.t = o.textContent); o.textContent = (on.has(k + ':' + o.value) ? '✓ ' : '') + t; }); });
  const box = $('area-now'); box.classList.toggle('on', !!list.length);
  box.innerHTML = list.length ? `<ul class="area-list">${list.map(a => `<li><span><b>${esc(AREA_KIND[a.k])}:</b> ${esc(areaName(a))}</span><button type="button" class="linkbtn area-rm" data-key="${esc(areaKey(a))}" title="Remove this area" aria-label="Remove ${esc(areaName(a))}">✕</button></li>`).join('')}</ul>
    <div class="area-acts">${list.length > 1 ? `<span>${list.length} areas: systems in any of them</span>` : ''}<span class="spacer"></span><button type="button" class="linkbtn" id="area-zoom">Zoom to ${list.length > 1 ? 'them' : 'it'}</button><button type="button" class="linkbtn" id="area-clear">✕ Clear${list.length > 1 ? ' all' : ''}</button></div>`
    : 'No area chosen: all of New Mexico.';
}
function fillAreaOptions(){
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`, sorted = (codes, name) => codes.map(c => [c, name(c)]).sort((x, y) => x[1].localeCompare(y[1]));
  const fips = [...new Set(S.sys.map(s => s.fips).filter(Boolean))], h10 = [...new Set(S.sys.map(s => s.huc10).filter(Boolean))], h8 = [...new Set(h10.map(h => h.slice(0, 8)))];
  $('a-county').innerHTML = '<option value="">Add a county…</option>' + sorted(fips, countyName).map(([c, n]) => opt(c, n)).join('');
  $('a-huc8').innerHTML = '<option value="">Add a subbasin…</option>' + sorted(h8, c => huc8Names[c] ? huc8Names[c] + ' · ' + c : c).map(([c, n]) => opt(c, n)).join('');
  $('a-huc10').innerHTML = '<option value="">Add a watershed…</option>' + sorted(h10, c => AREA_NAMES[c] || c).map(([c, n]) => opt(c, n)).join('');
  return h8;
}
async function loadHuc8Names(codes){
  try{
    const url = WBD + '4/query?where=' + encodeURIComponent('huc8 IN (' + codes.map(c => "'" + c + "'").join(',') + ')') + '&outFields=huc8,name&returnGeometry=false&f=json';
    const j = await (await fetchT(url, null, 60000)).json(); (j.features || []).forEach(f => { huc8Names[f.attributes.huc8] = f.attributes.name; });
    fillAreaOptions(); syncAreaControls(); renderList();
  }catch(e){ console.warn('HUC-8 names', e); }
}
async function drawArea(zoom){
  const g = S.layers.area, list = S.f.areas, tok = (S.areaTok = (S.areaTok || 0) + 1); g.clearLayers(); S.areaBounds = null; if(!list.length) return;
  const feats = list.filter(a => a.rings).map(a => ({type: 'Feature', properties: {}, geometry: {type: 'Polygon', coordinates: a.rings}}));
  const vals = k => list.filter(a => a.k === k).map(a => a.v);
  if(vals('county').length){
    try{ const all = await geo(COUNTY_URL); (all.features || []).forEach(f => { if(vals('county').includes(String(f.properties.GEOID))) feats.push(f); }); }catch(e){ console.warn('county outlines', e); }
  }
  for(const [k, layer] of [['huc8', 4], ['huc10', 5]]){
    const vs = vals(k); if(!vs.length) continue;
    try{ const j = await geo(WBD + layer + '/query?where=' + encodeURIComponent(k + ' IN (' + vs.map(v => "'" + v + "'").join(',') + ')') + '&outFields=' + k + ',name&outSR=4326&f=geojson&geometryPrecision=4'); feats.push(...(j.features || [])); }
    catch(e){ console.warn(k + ' outlines', e); }
  }
  if(tok !== S.areaTok || !feats.length) return;
  const gj = {type: 'FeatureCollection', features: feats};
  const line = halo => ({pane: 'refPane', color: halo ? '#fff' : MAPC.ink, weight: halo ? 5 : 2.2, opacity: halo ? .85 : 1, fill: false, interactive: false});
  const h = L.geoJSON(gj, {style: () => line(true)}).addTo(g); L.geoJSON(gj, {style: () => line(false)}).addTo(g);
  S.areaBounds = h.getBounds();
  if(zoom) zoomArea();
}
function zoomArea(){ try{ if(S.areaBounds && S.areaBounds.isValid()) S.map.fitBounds(S.areaBounds.pad(.04)); }catch(e){} }
// drawing
function startDraw(){
  if(S.drawing){ finishDraw(); return; }
  mview('map'); document.body.classList.add('drawing');
  S.drawing = {pts: [], g: L.layerGroup().addTo(S.map)};
  S.map.doubleClickZoom.disable(); S.map.getContainer().classList.add('drawing');
  $('draw-bar').classList.remove('hidden'); $('btn-draw').classList.add('on'); $('btn-draw').textContent = 'Finish the area'; sketch();
}
function sketch(){
  const d = S.drawing; if(!d) return; d.g.clearLayers();
  if(d.pts.length > 1) L.polyline(d.pts.concat(d.pts.length > 2 ? [d.pts[0]] : []), {color: MAPC.ink, weight: 2, dashArray: '5 4', interactive: false}).addTo(d.g);
  d.pts.forEach((p, i) => L.circleMarker(p, {radius: i ? 4 : 6, color: i ? MAPC.ink : '#fff', weight: 1.6, fillColor: i ? '#fff' : MAPC.ink, fillOpacity: 1, interactive: false}).addTo(d.g));
  const n = d.pts.length, tap = compact() ? 'Tap' : 'Click'; $('draw-n').textContent = !n ? tap + ' the first point' : n + ' point' + (n === 1 ? '' : 's') + (n >= 3 ? (compact() ? ' · tap Finish' : ' · double-click or click the first point to finish') : '');
}
function endDraw(){
  const d = S.drawing; if(!d) return; S.map.removeLayer(d.g); S.drawing = null; document.body.classList.remove('drawing');
  setTimeout(() => S.map.doubleClickZoom.enable(), 300); S.map.getContainer().classList.remove('drawing');
  $('draw-bar').classList.add('hidden'); $('btn-draw').classList.remove('on'); $('btn-draw').textContent = '⬠ Draw an area';
}
function finishDraw(){
  const d = S.drawing; if(!d) return;
  const pts = d.pts.filter((p, i) => i === 0 || S.map.distance(p, d.pts[i - 1]) > 1); endDraw();
  if(pts.length < 3){ toast('An area needs at least 3 points'); return; }
  const ring = pts.map(p => [+p.lng.toFixed(5), +p.lat.toFixed(5)]); ring.push(ring[0]);
  addArea({k: 'draw', name: pts.length + ' points', rings: [ring]});
}
// an uploaded boundary: GeoJSON (Polygon, MultiPolygon, features of them) or KML polygons, in longitude/latitude
// ---- reading a boundary file: KML, KMZ, GeoJSON, shapefile (.zip, or .shp with .prj), CSV, WKT, GPX ---------------------------
// Polygons only. Coordinates may be longitude/latitude, or projected in a Transverse Mercator system (UTM, NM State Plane), which
// is converted using the .prj (shapefile) or the GeoJSON "crs".
async function unzipFiles(buf){
  const dv = new DataView(buf), u8 = new Uint8Array(buf), out = {};
  let e = buf.byteLength - 22; while(e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if(e < 0) throw new Error('it is not a readable zip file');
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true), dec = new TextDecoder();
  for(let k = 0; k < n; k++){
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = u8.subarray(start, start + size);
    out[name] = async () => { if(method === 0) return data; if(method !== 8) throw new Error('its zip compression is not supported');
      return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); };
  }
  return out;
}
function shpRings(buf){
  const dv = new DataView(buf), rings = [];
  if(buf.byteLength < 100 || dv.getInt32(0) !== 9994) throw new Error('the .shp file is not a shapefile');
  for(let p = 100; p + 12 <= buf.byteLength;){
    const len = dv.getInt32(p + 4) * 2, t = dv.getInt32(p + 8, true);
    if(t === 5 || t === 15 || t === 25){
      const np = dv.getInt32(p + 44, true), npt = dv.getInt32(p + 48, true), pts = p + 52 + np * 4, parts = [];
      for(let i = 0; i < np; i++) parts.push(dv.getInt32(p + 52 + i * 4, true)); parts.push(npt);
      for(let i = 0; i < np; i++){ const r = []; for(let j = parts[i]; j < parts[i + 1]; j++) r.push([dv.getFloat64(pts + j * 16, true), dv.getFloat64(pts + j * 16 + 8, true)]); if(r.length >= 3) rings.push(r); }
    } else if(t !== 0) throw new Error('the shapefile holds ' + ({1: 'points', 3: 'lines', 8: 'points', 11: 'points', 13: 'lines', 21: 'points', 23: 'lines'}[t] || 'shapes of type ' + t) + ', not polygons');
    p += 8 + len;
  }
  return rings;
}
// Transverse Mercator parameters: from a .prj (WKT), or from an EPSG code for the systems used in New Mexico
const TM_EPSG = {26912: [-111, 0, .9996, 500000, 0, 1], 32612: [-111, 0, .9996, 500000, 0, 1], 6341: [-111, 0, .9996, 500000, 0, 1],
  26913: [-105, 0, .9996, 500000, 0, 1], 32613: [-105, 0, .9996, 500000, 0, 1], 6342: [-105, 0, .9996, 500000, 0, 1],
  32112: [-104 - 1 / 3, 31, .999909091, 165000, 0, 1], 32113: [-106.25, 31, .9999, 500000, 0, 1], 32114: [-107 - 5 / 6, 31, .999916667, 830000, 0, 1],
  2257: [-104 - 1 / 3, 31, .999909091, 541337.5, 0, 0.3048006096012192], 2258: [-106.25, 31, .9999, 1640416.667, 0, 0.3048006096012192], 2259: [-107 - 5 / 6, 31, .999916667, 2723091.667, 0, 0.3048006096012192]};
function tmFromPrj(prj){
  if(!/PROJCS/i.test(prj)) return null;
  if(!/Transverse_Mercator/i.test(prj)) throw new Error('it is projected in ' + ((prj.match(/PROJECTION\["([^"]+)"/i) || [])[1] || 'a projection') + ', which the page can\'t convert; save it as longitude/latitude (WGS 84), UTM or NM State Plane');
  const par = k => { const m = prj.match(new RegExp('PARAMETER\\["' + k + '",\\s*([-\\d.eE+]+)', 'i')); return m ? +m[1] : 0; };
  const sph = prj.match(/SPHEROID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i), unit = [...prj.matchAll(/UNIT\["[^"]*",\s*([\d.eE+-]+)/gi)].pop();
  return {lon0: par('Central_Meridian') || par('longitude_of_center'), lat0: par('Latitude_Of_Origin'), k0: par('Scale_Factor') || 1, fe: par('False_Easting'), fn: par('False_Northing'),
    unit: unit ? +unit[1] : 1, a: sph ? +sph[1] : 6378137, f: sph && +sph[2] ? 1 / +sph[2] : 1 / 298.257222101};
}
const tmEpsg = c => { const t = TM_EPSG[c]; return t ? {lon0: t[0], lat0: t[1], k0: t[2], fe: t[3], fn: t[4], unit: t[5], a: 6378137, f: 1 / 298.257222101} : null; };
// inverse Transverse Mercator (Snyder, USGS PP 1395, eq. 8-12 ff.)
function tmInverse(x, y, P){
  const a = P.a, e2 = 2 * P.f - P.f * P.f, ep2 = e2 / (1 - e2), rad = Math.PI / 180, k0 = P.k0;
  const Mf = ph => a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * ph - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * ph) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * ph) - (35 * e2 ** 3 / 3072) * Math.sin(6 * ph));
  const X = (x - P.fe) * P.unit, M = Mf(P.lat0 * rad) + (y - P.fn) * P.unit / k0;
  const mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, s = Math.sin(p1), N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5, D = X / (N1 * k0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = P.lon0 * rad + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
  return [lon / rad, lat / rad];
}
const wktRings = t => [...String(t).matchAll(/\(([^()]+)\)/g)].map(m => m[1].split(',').map(q => q.trim().split(/\s+/).map(Number)).filter(q => isFinite(q[0]) && isFinite(q[1])).map(q => [q[0], q[1]])).filter(r => r.length >= 3);
function csvRows(txt){
  const rows = [], re = /("([^"]|"")*"|[^,\r\n]*)(,|\r?\n|$)/g; let row = [], m;
  while((m = re.exec(txt)) && m[0] !== ''){ row.push(m[1].replace(/^"|"$/g, '').replace(/""/g, '"')); if(m[3] !== ','){ rows.push(row); row = []; } }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
function csvRings(txt){
  const R = csvRows(txt); if(R.length < 2) throw new Error('the CSV has no rows');
  const h = R[0].map(c => c.trim().toLowerCase()), col = names => h.findIndex(c => names.includes(c));
  const w = col(['wkt', 'geometry', 'geom', 'the_geom', 'shape', 'polygon']);
  if(w >= 0 && R.slice(1).some(r => /POLYGON/i.test(r[w] || ''))) return R.slice(1).flatMap(r => wktRings(r[w] || ''));
  const x = col(['lon', 'long', 'longitude', 'lng', 'x', 'easting', 'point_x']), y = col(['lat', 'latitude', 'y', 'northing', 'point_y']);
  if(x < 0 || y < 0) throw new Error('the CSV needs longitude and latitude columns (lon/lat, longitude/latitude or x/y), or a WKT column');
  const g = col(['part', 'ring', 'polygon_id', 'shape_id', 'id', 'name', 'group']), by = new Map();
  R.slice(1).forEach(r => { const q = [+r[x], +r[y]]; if(!isFinite(q[0]) || !isFinite(q[1]) || r[x] === '' || r[y] === '') return; const k = g >= 0 ? r[g] : ''; if(!by.has(k)) by.set(k, []); by.get(k).push(q); });
  return [...by.values()].filter(r => r.length >= 3);
}
async function loadBoundary(fileList){
  const files = [...fileList], ext = f => (f.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
  const name = files.map(f => f.name).join(' + ');
  let rings = [], prj = null, tm = null;
  const fromXml = txt => { const doc = new DOMParser().parseFromString(txt, 'text/xml');
    doc.querySelectorAll('Polygon coordinates, coordinates').forEach(c => { if(!c.closest('Polygon')) return; const r = c.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(q => isFinite(q[0]) && isFinite(q[1])).map(q => [q[0], q[1]]); if(r.length >= 3) rings.push(r); });
    [['trk', 'trkpt'], ['rte', 'rtept']].forEach(([a, b]) => doc.querySelectorAll(a).forEach(t => { const r = [...t.querySelectorAll(b)].map(p => [+p.getAttribute('lon'), +p.getAttribute('lat')]); if(r.length >= 3) rings.push(r); })); };
  const fromJson = txt => { const g = JSON.parse(txt), add = geom => { if(!geom) return;
      if(geom.type === 'Polygon') geom.coordinates.forEach(r => rings.push(r));
      else if(geom.type === 'MultiPolygon') geom.coordinates.forEach(pl => pl.forEach(r => rings.push(r)));
      else if(geom.type === 'GeometryCollection') (geom.geometries || []).forEach(add); };
    (g.type === 'FeatureCollection' ? (g.features || []).map(f => f.geometry) : g.type === 'Feature' ? [g.geometry] : [g]).forEach(add);
    const c = g.crs && g.crs.properties && String(g.crs.properties.name || ''), code = c && +(c.match(/(\d{4,5})\s*$/) || [])[1];
    if(code && code !== 4326 && code !== 4269 && code !== 4283) tm = tmEpsg(code) || (() => { throw new Error('its coordinates are in EPSG:' + code + ', which the page can\'t convert; save it as longitude/latitude (WGS 84)'); })(); };
  const byText = (txt, e) => { if(e === 'kml' || e === 'gpx' || /^\s*</.test(txt)) fromXml(txt); else if(e === 'csv') rings.push(...csvRings(txt));
    else if(e === 'wkt' || e === 'txt' || /^\s*(MULTI)?POLYGON/i.test(txt)) rings.push(...wktRings(txt)); else fromJson(txt); };
  const zip = files.find(f => ['zip', 'kmz'].includes(ext(f)));
  if(zip){
    const z = await unzipFiles(await zip.arrayBuffer()), names = Object.keys(z), pick = re => names.find(n => re.test(n) && !/^__MACOSX\//.test(n));
    const kml = pick(/\.kml$/i), shp = pick(/\.shp$/i), gj = pick(/\.(geo)?json$/i), csv = pick(/\.csv$/i);
    if(kml) fromXml(new TextDecoder().decode(await z[kml]()));
    else if(shp){ rings = shpRings((await z[shp]()).slice().buffer); const p = pick(new RegExp(shp.replace(/\.shp$/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.prj$', 'i')) || pick(/\.prj$/i); if(p) prj = new TextDecoder().decode(await z[p]()); }
    else if(gj) fromJson(new TextDecoder().decode(await z[gj]()));
    else if(csv) rings.push(...csvRings(new TextDecoder().decode(await z[csv]())));
    else throw new Error('no KML, shapefile, GeoJSON or CSV inside it');
  } else if(files.some(f => ext(f) === 'shp')){
    rings = shpRings(await files.find(f => ext(f) === 'shp').arrayBuffer());
    const p = files.find(f => ext(f) === 'prj'); if(p) prj = await p.text();
  } else {
    const f = files.find(f => !['prj', 'dbf', 'shx', 'cpg'].includes(ext(f)));
    if(!f) throw new Error('choose the .shp file too (with its .prj), or the zipped shapefile');
    byText(await f.text(), ext(f));
  }
  if(!rings.length) throw new Error('no polygons found in it');
  if(prj) tm = tmFromPrj(prj) || tm;
  const off = rings.some(r => r.some(q => Math.abs(q[0]) > 180 || Math.abs(q[1]) > 90));
  if(tm) rings = rings.map(r => r.map(q => tmInverse(q[0], q[1], tm)));
  else if(off) throw new Error('its coordinates are projected and there is no .prj to say how; include the .prj (or the zipped shapefile), or save it as longitude/latitude');
  if(rings.some(r => r.some(q => !isFinite(q[0]) || !isFinite(q[1]) || Math.abs(q[0]) > 180 || Math.abs(q[1]) > 90))) throw new Error('its coordinates could not be read as longitude/latitude');
  rings = rings.map(r => r.map(q => [+(+q[0]).toFixed(5), +(+q[1]).toFixed(5)]));
  addArea({k: 'file', name, rings});
  return name;
}

const LAYERS = [   // reference layers in the legend, in groups; state in S.f.lay
  {g: 'Map layers', k: 'all', t: 'All public water systems', tip: 'Every system, not only those listed; click any of them for its page'},
  {g: 'Map layers', k: 'areas', t: 'Service areas (OSE)', tip: 'The State Engineer\'s outlines of public water system service areas'},
  {g: 'Map layers', k: 'wells', t: 'Wells with water levels near the systems listed', tip: 'Every well with water-level readings in the NM Unified Water Data API within the distance chosen in Data Filters of a listed system\'s supply wells; it follows that distance'},
  {g: 'Drought', k: 'dm', t: 'Drought Monitor this week', tip: 'U.S. Drought Monitor, the current week'},
  {g: 'Wildfire', k: 'fires', t: 'Wildfire perimeters, last five years', tip: 'NIFC fire perimeters in New Mexico for the last five years, and this year\'s current perimeters (through NMED); hover a fire for its name, click it for its details'},
  {g: 'Wildfire', k: 'whp', t: 'Wildfire hazard potential (USFS)', tip: 'Forest Service Wildfire Hazard Potential 2024: how hard a fire here would be to manage, in five classes. Hover for the class under the pointer, click for the class and what surrounds the point'},
  {g: 'Flood (FEMA)', k: 'flood', t: 'Flood hazard zones', tip: 'FEMA National Flood Hazard Layer flood zones, shown at every zoom; hover for the zone under the pointer, click for the zone, base flood elevation and depth. Zoomed out, one click covers a lot of ground and catches several zones, and it says how wide'},
  {g: 'Flood (FEMA)', k: 'floodmap', t: 'Where FEMA has mapped flooding', tip: 'Where a FEMA flood study exists at all. Outside it, no flood zone is drawn because none has been mapped, which is not the same as no flood risk'},
  {g: 'Climate (PRISM)', k: 'prismppt', t: 'Average yearly precipitation (1991–2020)', tip: 'PRISM 30-year average yearly precipitation in inches, the current 1991–2020 normals, through Portland State for the USDA-NRCS. Hover or click for the figure at a point; a click also gives the average low, mean and high temperature there'},
  {g: 'Climate (PRISM)', k: 'prismtemp', t: 'Average temperature (1981–2010)', tip: 'PRISM 30-year average temperature in °F, through NM EMNRD. Still the 1981–2010 normals: every 1991–2020 temperature service that can be reached is tiles-only and cannot answer a click. Hover or click for the figure at a point'},
  {g: 'Land and boundaries', k: 'regional', t: 'Regionalization efforts (RCAC)', tip: 'The regionalization efforts RCAC maps in New Mexico: systems joining up to share an operator, a source, billing or a board. Hover for the effort, click for the system RCAC ties it to'},
  {g: 'Land and boundaries', k: 'publands', t: 'Public lands', tip: 'Who manages the surface: BLM, Forest Service, Park Service, tribal land through the Bureau of Indian Affairs, state and the rest, from the BLM national Surface Management Agency layer. Hover for the manager under the pointer, click for more'},
  {g: 'Land and boundaries', k: 'colonias', t: 'Colonias (HUD)', tip: 'HUD colonia boundaries (through NMED); colonias qualify for set-aside infrastructure funding'},
  {g: 'Land and boundaries', k: 'basins', t: 'OSE declared groundwater basins', tip: 'The groundwater basins the State Engineer has declared, where new wells need an OSE permit'},
  {g: 'Land and boundaries', k: 'regs', t: 'OSE water-right regulation areas', tip: 'Critical management areas, well limits and other OSE rules for new appropriations and transfers'},
  {g: 'Land and boundaries', k: 'counties', t: 'County boundaries', tip: 'Every county outline. The same switch is in Area Filter; either one works'}
];   // HUC-8 outlines are set aside for now; the switch is hidden in Area & search
const RASTER_LAYERS = ['whp', 'flood', 'floodmap', 'publands', 'prismppt', 'prismtemp'];   // drawn as tiles by the publishing agency, not as polygons
function setTiles(){
  const k0 = S.f.basemap || 'terrain', k = k0 === 'light' && document.documentElement.dataset.theme === 'dark' ? 'dark' : k0;
  if(S.tileKey === k) return;
  (S.tiles || []).forEach(t => S.map.removeLayer(t));
  const urls = [].concat(BASEMAPS[k]), mz = BASEMAP_MAXZOOM[k] || 16;
  S.tiles = urls.map((u, i) => L.tileLayer(u, {maxZoom: mz,
    attribution: i ? '' : 'Esri and contributors · NMED · NM OSE · NM Unified Water Data API · U.S. Drought Monitor · NIFC · HUD · BLM'}).addTo(S.map));
  S.tileKey = k;
}
// a touch screen: map points take a tap up to 12 px outside their edge, and chart labels close by themselves (see swsTouch)
const TOUCH = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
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
  return `<button type="button" class="lg-sec lg-tog" data-lgsec="Systems" aria-expanded="true"><span class="lg-car" aria-hidden="true"></span>Systems <small>circle size = people served</small></button><div class="lg-grp" data-lggrp="Systems">
    ${row(svgSym('circle', MAPC.own, MAPC.edge, 1), 'A supply well is measured')}
    ${row(svgSym('circle', MAPC.near, MAPC.edge, 1), `Only a nearby well (within ${r} mi) is measured`)}
    ${row(svgSym('circle', MAPC.gap, MAPC.edge, 1), `No counted well within ${r} mi (none measured, or only of another depth or unit)`)}
    ${row(svgSym('circle', '#fff', MAPC.other, 1.3), 'Other system, not in the list', 'lg-other')}
    <div class="lg-note">Measured: a water-level reading in ${y} or later.</div>
    </div><div class="lg-selsec"><button type="button" class="lg-sec lg-tog" data-lgsec="Selected system" aria-expanded="true"><span class="lg-car" aria-hidden="true"></span>Selected system</button><div class="lg-grp" data-lggrp="Selected system">
    ${row(svgSym('dia', MAPC.own, '#fff', 1.4), 'Supply well with water levels')}
    ${row(svgSym('dia', '#fff', MAPC.ink, 1.6), 'Supply well or spring, no water levels')}
    ${row(svgSym('tri', MAPC.near, MAPC.edge, 1), 'Nearby well with water levels')}
    ${S.f.unk ? '' : row(svgSym('tri', '#fff', MAPC.edge, 1.2), 'Nearby well, depth unknown (not counted)')}
    ${row(svgSym('ring', 'none', MAPC.ink, 2), 'Well in the chart')}
    ${row(svgSym('area', 'rgba(15,110,99,.1)', 'var(--accent)', 1.5), 'Service area (OSE)')}
    ${row(svgSym('dash', 'none', 'var(--muted)', 1.2), `${r} mi from the supply wells`)}
    <div class="lg-note">Click a diamond or triangle to chart it.</div></div></div>`;
}
// Every legend section folds. A section is a button plus the group that follows it, so it works from the keyboard like any
// button and reads as one to a screen reader; which sections are folded is kept by section name, so it survives a redraw and
// the next visit. Folding only hides the rows - a folded section's layers stay on the map and its switches stay as they were.
const lgShut = () => S._lgShut || (S._lgShut = store.get('swsLegendSecs', {}));
function setLgSec(el, shut){
  const g = el.dataset.lgsec, grp = el.parentNode.querySelector('.lg-grp[data-lggrp="' + (window.CSS && CSS.escape ? CSS.escape(g) : g) + '"]');
  el.classList.toggle('shut', shut); el.setAttribute('aria-expanded', shut ? 'false' : 'true');
  if(grp) grp.hidden = shut;
  const m = lgShut(); if(shut) m[g] = 1; else delete m[g]; store.set('swsLegendSecs', m);
}
function wireLegendSections(root){
  const m = lgShut();
  root.querySelectorAll('.lg-tog').forEach(b => {
    if(!b.dataset.wired){ b.dataset.wired = '1'; b.addEventListener('click', () => setLgSec(b, !b.classList.contains('shut'))); }
    setLgSec(b, !!m[b.dataset.lgsec]);
  });
}
function buildMap(){
  S.map = L.map('map', {preferCanvas: true, renderer: L.canvas({tolerance: TOUCH ? 12 : 3})}).setView([34.4, -106.1], 6); setTiles();
  S.map.createPane('refPane'); S.map.getPane('refPane').style.zIndex = 350;   // reference polygons under the markers
  S.map.createPane('rastPane'); S.map.getPane('rastPane').style.zIndex = 250;   // hazard tiles under the reference polygons
  S.layers.ref0 = L.layerGroup().addTo(S.map); S.layers.area = L.layerGroup().addTo(S.map); S.layers.wells = L.layerGroup().addTo(S.map);
  S.layers.sys = L.layerGroup().addTo(S.map); S.layers.focus = L.layerGroup().addTo(S.map); S.layers.ref = L.layerGroup().addTo(S.map);
  const lg = document.createElement('div'); lg.id = 'map-legend';
  if(store.get('swsLegendShut', $('map').offsetWidth < 620)) lg.classList.add('collapsed');   // folded by default on a narrow map
  lg.innerHTML = `<div class="lg-head" role="button" tabindex="0" aria-expanded="${!lg.classList.contains('collapsed')}"><span>Legend and layers</span><b>${lg.classList.contains('collapsed') ? '▸' : '▾'}</b></div>
    <div class="lg-body">
      <div id="lg-key"></div>
      ${LAYERS.map((l, i) => `${i === 0 || LAYERS[i - 1].g !== l.g ? `${i ? '</div>' : ''}<button type="button" class="lg-sec lg-tog" data-lgsec="${esc(l.g)}" aria-expanded="true"><span class="lg-car" aria-hidden="true"></span>${l.g}</button><div class="lg-grp" data-lggrp="${esc(l.g)}">` : ''}<label title="${esc(l.tip)}"><input type="checkbox" data-lay="${l.k}"> ${l.t}${l.k === 'all' ? ' <small>(' + S.sys.length.toLocaleString() + ')</small>' : ''}<small data-n="${l.k}"></small></label>${l.k === 'wells' ? '<div class="lg-sub" id="lg-wells-key"></div>' : ''}${l.k === 'dm' ? '<div class="dmkey" title="D0 abnormally dry to D4 exceptional drought">' + DM_COLORS.map(c => `<span style="background:${c}"></span>`).join('') + '</div>' : ''}${l.k === 'whp' ? '<div class="dmkey" title="Very low to very high wildfire hazard potential">' + WHP_CLASSES.map(c => `<span style="background:rgb(${c[2].join(',')})"></span>`).join('') + '</div><div class="lg-sub" id="lg-whp-key"></div>' : ''}${l.k === 'flood' ? '<div class="lg-sub" id="lg-flood-key"></div>' : ''}${l.k === 'publands' ? '<div class="lg-sub" id="lg-sma-key"></div>' : ''}${l.k === 'prismppt' ? '<div class="dmkey" title="Driest to wettest, 6 to 50 inches a year">' + PRISM_PPT_RAMP.map(c => `<span style="background:rgb(${c.join(',')})"></span>`).join('') + '</div><div class="lg-sub" id="lg-ppt-key"></div>' : ''}${l.k === 'prismtemp' ? '<div class="dmkey" title="Coldest to hottest, 29 to 65 °F">' + PRISM_TMP_RAMP.map(c => `<span style="background:rgb(${c.join(',')})"></span>`).join('') + '</div><div class="lg-sub" id="lg-tmp-key"></div>' : ''}`).join('')}</div>
    </div>`;
  $('map').appendChild(lg);
  L.DomEvent.disableClickPropagation(lg); L.DomEvent.disableScrollPropagation(lg);
  const head = lg.querySelector('.lg-head'), toggle = () => { const shut = lg.classList.toggle('collapsed'); head.querySelector('b').textContent = shut ? '▸' : '▾'; head.setAttribute('aria-expanded', String(!shut)); store.set('swsLegendShut', shut); };
  head.addEventListener('click', toggle); head.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); } });
  wireLegendSections(lg);
  document.querySelectorAll('input[data-lay]').forEach(inp => { inp.checked = !!S.f.lay[inp.dataset.lay]; inp.addEventListener('change', () => {
    const k = inp.dataset.lay; S.f.lay[k] = inp.checked;
    document.querySelectorAll('input[data-lay="' + k + '"]').forEach(o => { o.checked = inp.checked; });   // the same layer may have a switch in another panel
    saveFilters(); renderLayers(); renderMapSystems(); }); });
  lg.classList.toggle('all-on', !!S.f.lay.all);
  $('basemap').value = S.f.basemap || 'terrain';
  $('basemap').addEventListener('change', e => { S.f.basemap = e.target.value; saveFilters(); setTiles(); });
  // the map follows its box (panel drags, enlarge, window size)
  let raf = null; new ResizeObserver(() => { if(raf) return; raf = requestAnimationFrame(() => { raf = null; S.map.invalidateSize({pan: false}); }); }).observe($('map'));
  renderLayers();
  // drawing an area: click points, double-click or click the first point to finish
  S.map.on('click', e => { const d = S.drawing; if(!d) return;
    if(d.pts.length >= 3 && S.map.latLngToContainerPoint(d.pts[0]).distanceTo(S.map.latLngToContainerPoint(e.latlng)) < 10){ finishDraw(); return; }
    d.pts.push(e.latlng); sketch(); });
  S.map.on('dblclick', () => { if(S.drawing) finishDraw(); });
  // hazard layers: keep the zoom note right, read the value under the pointer, and open the full reading on click
  S.map.on('zoomend', () => { if(RASTER_LAYERS.some(k => S.f.lay[k])) renderRasters(); });
  let hovT = null;
  const dropTip = () => { clearTimeout(hovT); if(S.rastTip){ S.map.closeTooltip(S.rastTip); S.rastTip = null; } };
  S.map.on('mousemove', e => {
    if(TOUCH || S.drawing || !RASTER_LAYERS.some(k => S.f.lay[k])){ if(S.rastTip) dropTip(); return; }
    clearTimeout(hovT); const ll = e.latlng; hovT = setTimeout(() => hazardHover(ll), 300);
  });
  S.map.on('mouseout', dropTip);
  S.map.on('movestart', dropTip);
  S.map.on('click', e => {
    if(S.drawing || e.propagatedFrom || e.layer) return;   // a fire, colonia or system opens its own popup
    if(!RASTER_LAYERS.some(k => S.f.lay[k])) return;
    const was = S.map._popup;
    setTimeout(() => { if(S.map._popup && S.map._popup !== was && S.map._popup.isOpen()) return; hazardPopup(e.latlng); }, 0);
  });
}
const geoCache = new Map();
async function geo(url){
  if(!geoCache.has(url)){ const p = fetchT(url, null, 60000).then(r => r.json()).then(j => { if(j && j.error) throw new Error(j.error.message || 'error'); return j; });
    geoCache.set(url, p); p.catch(() => geoCache.delete(url)); }   // a failure is not kept, so it is tried again
  return geoCache.get(url); }

// ---- Hazard layers drawn as tiles by the agency that publishes them (FEMA flood, USFS wildfire hazard) -------------------
// Each tile asks the service for that tile's own box, so nothing has to be downloaded for the whole state.
const ArcTiles = L.TileLayer.extend({
  initialize(url, extra, opts){ L.TileLayer.prototype.initialize.call(this, '', opts); this._svc = url; this._extra = extra || {}; this._win = (opts || {}).scaleWindow || null; },
  getTileUrl(coords){
    const b = this._tileCoordsToBounds(coords), P = L.CRS.EPSG3857,
      sw = P.project(b.getSouthWest()), ne = P.project(b.getNorthEast()), sz = this.getTileSize();
    const q = Object.assign({bbox: [sw.x, sw.y, ne.x, ne.y].join(','), bboxSR: '3857',
      imageSR: '3857', size: sz.x + ',' + sz.y, format: 'png32', transparent: 'true', f: 'image'}, this._extra);
    const w = this._win;
    if(w){   // the scale the service would compute for this tile at the usual 96 dpi, then the dpi that lands it in range
      const s96 = (ne.x - sw.x) * 96 / (sz.x * 0.0254);
      let dpi = 96;
      if(w.min && s96 > w.min) dpi = 96 * (w.min * 0.9) / s96;        // zoomed out past its limit
      else if(w.max && s96 < w.max) dpi = 96 * (w.max * 1.1) / s96;   // zoomed in past its limit
      q.dpi = dpi.toFixed(4);
    }
    return this._svc + '?' + new URLSearchParams(q);
  }
});
const RASTER_DEF = {
  whp: () => new ArcTiles(WHP_URL + '/exportImage', {}, {pane: 'rastPane', opacity: .55, maxZoom: 19,
    attribution: 'USDA Forest Service — Wildfire Risk to Communities'}),
  flood: () => new ArcTiles(NFHL_URL + '/export', {layers: 'show:28'}, {pane: 'rastPane', opacity: .85, maxZoom: 19,
    scaleWindow: NFHL_SCALE.zones, attribution: 'FEMA National Flood Hazard Layer'}),
  floodmap: () => new ArcTiles(NFHL_URL + '/export', {layers: 'show:0'}, {pane: 'rastPane', opacity: .5, maxZoom: 19,
    scaleWindow: NFHL_SCALE.mapped, attribution: 'FEMA National Flood Hazard Layer'}),
  // BLM serves these already drawn, so they are plain tiles: no scale window to work around
  publands: () => L.tileLayer(SMA_URL + '/tile/{z}/{y}/{x}', {pane: 'rastPane', opacity: .45, maxZoom: 19,
    attribution: 'BLM Surface Management Agency'}),
  prismppt: () => new ArcTiles(PRISM_PPT_URL + '/exportImage', {renderingRule: PRISM_PPT_RULE}, {pane: 'rastPane', opacity: .5, maxZoom: 19,
    attribution: 'PRISM Climate Group, Oregon State University, through Portland State for USDA-NRCS'}),
  prismtemp: () => new ArcTiles(PRISM_MAP_URL + '/export', {layers: 'show:3'}, {pane: 'rastPane', opacity: .5, maxZoom: 19,
    attribution: 'PRISM Climate Group, Oregon State University, through NM EMNRD'})
};
// A layer can have its switch in more than one panel (counties is in the legend and in Area Filter), so the count goes to
// every place that shows it, and the legend's own spans carry data-n rather than a second copy of the same id.
const layNote = (k, txt) => {
  const t = txt ? ' ' + txt : '', el = $('lay-n-' + k);
  if(el) el.textContent = t;
  document.querySelectorAll('[data-n="' + k + '"]').forEach(e => { e.textContent = t; });
};
// switch the tile layers on and off without rebuilding them, so they don't flicker on every filter change
function renderRasters(){
  S.rast = S.rast || {};
  RASTER_LAYERS.forEach(k => {
    const want = !!S.f.lay[k];
    if(want && !S.rast[k]){ S.rast[k] = RASTER_DEF[k]().addTo(S.map); }
    else if(!want && S.rast[k]){ S.map.removeLayer(S.rast[k]); delete S.rast[k]; }
  });
  layNote('flood');
  layNote('floodmap');
  layNote('whp', S.f.lay.whp ? '(2024)' : '');
  const fk = $('lg-flood-key');
  if(fk) fk.innerHTML = !S.f.lay.flood ? '' : FLD_KEY.map(([c, en, es]) => `<div class="lg-keyrow"><span class="lg-chip" style="background:${c}"></span><span>${esc(tx(en, es))}</span></div>`).join('');
  const pk = $('lg-ppt-key');
  if(pk) pk.textContent = !S.f.lay.prismppt ? '' : tx('Pale is dry, deep blue is wet, stretched over about 6 to 40 inches a year. 1991–2020 normals.',
    'Lo pálido es seco, el azul profundo es húmedo, extendido sobre unas 6 a 40 pulgadas al año. Normales 1991–2020.');
  const tk = $('lg-tmp-key');
  if(tk) tk.textContent = !S.f.lay.prismtemp ? '' : tx('About 29 °F a year at the coldest to about 65 °F at the hottest. 1981–2010 normals.',
    'De unos 29 °F al año en lo más frío a unos 65 °F en lo más cálido. Normales 1981–2010.');
  const sk = $('lg-sma-key');
  if(sk) sk.innerHTML = !S.f.lay.publands ? '' : SMA_KEY.filter(x => x[3])
    .map(([, en, es, c]) => `<div class="lg-keyrow"><span class="lg-chip" style="background:rgb(${c.join(',')})"></span><span>${esc(tx(en, es))}</span></div>`).join('') +
    `<div class="lg-keyrow"><span>${esc(tx('Land left blank is private, or not in the layer.', 'El terreno en blanco es privado, o no está en la capa.'))}</span></div>`;
  const wk = $('lg-whp-key');
  if(wk) wk.innerHTML = !S.f.lay.whp ? '' : esc(tx('Very low to very high. Towns, water and farmland carry no rating.',
    'De muy bajo a muy alto. Los pueblos, el agua y las tierras de cultivo no llevan clasificación.'));
}
// ---- reading a hazard value at one point ---------------------------------------------------------------------------------
// One small image from the wildfire service, read back as pixels: the class at the point and the classes around it.
// Developed land, open water and farmland carry no rating at all, so a point can be blank while the ground around it is rated
// high; that is why a click reports the surroundings and not only the point.
// A browser allows only a handful of connections to one host at a time, and a hazard layer can have thirty tiles in flight,
// so a reading asked for just then can be dropped. That would leave a blank which could be read as "no hazard here", so it
// is retried, waiting longer each time for the tiles to finish rather than racing them.
async function retry1(fn, waits = [900, 2200, 4000]){
  for(let i = 0; ; i++){
    try{ return await fn(); }
    catch(e){
      if(i >= waits.length) throw e;
      await new Promise(r => setTimeout(r, waits[i]));
    }
  }
}
const whpCache = new Map();
function whpSample(lat, lon, n){
  const key = n + ':' + lat.toFixed(4) + ',' + lon.toFixed(4);
  if(whpCache.has(key)) return whpCache.get(key);
  const pr = (async () => {
    const P = L.CRS.EPSG3857, c = P.project(L.latLng(lat, lon)), h = n * 30 / 2,
      url = WHP_URL + '/exportImage?' + new URLSearchParams({bbox: [c.x - h, c.y - h, c.x + h, c.y + h].join(','),
        bboxSR: '3857', imageSR: '3857', size: n + ',' + n, format: 'png32', transparent: 'true', f: 'image'});
    const bmp = await createImageBitmap(await retry1(async () => (await fetchT(url, null, 20000)).blob()));
    const cv = document.createElement('canvas'); cv.width = cv.height = n;
    const cx = cv.getContext('2d', {willReadFrequently: true}); cx.drawImage(bmp, 0, 0); if(bmp.close) bmp.close();
    const d = cx.getImageData(0, 0, n, n).data, tally = WHP_CLASSES.map(() => 0), mid = n >> 1;
    let blank = 0, at = null;
    for(let j = 0; j < n; j++) for(let i = 0; i < n; i++){
      const o = (j * n + i) * 4; let ci = null;
      if(d[o + 3] < 128) blank++;
      else { let bd = Infinity;
        WHP_CLASSES.forEach(([, , rgb], k) => { const dd = (d[o] - rgb[0]) ** 2 + (d[o + 1] - rgb[1]) ** 2 + (d[o + 2] - rgb[2]) ** 2;
          if(dd < bd){ bd = dd; ci = k; } });
        tally[ci]++; }
      if(i === mid && j === mid) at = ci;
    }
    return {at, tally, blank, total: n * n, metres: n * 30};
  })();
  whpCache.set(key, pr); pr.catch(() => whpCache.delete(key));
  return pr;
}
const whpName = i => i == null ? null : tx(WHP_CLASSES[i][0], WHP_CLASSES[i][1]);
// FEMA matches within a few screen pixels of the click, so zoomed out one click covers a lot of ground and catches several
// zones. This is how wide it is, so the answer can say so rather than present one of them as the zone at the point.
const clickSpanM = lat => 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * Math.pow(2, S.map.getZoom())) * 4;
const fmtLen = m => m >= 1000 ? fmt(m / 1000, 1) + ' km' : fmt(Math.round(m)) + ' m';
// One call gives precipitation and all three temperatures at a point, so either PRISM layer can report the lot.
const prismPtCache = new Map();
function prismSample(lat, lon){
  const key = lat.toFixed(4) + ',' + lon.toFixed(4);
  if(prismPtCache.has(key)) return prismPtCache.get(key);
  const pr = (async () => {
    const num = v => { const t = v == null ? '' : String(v).trim();
      if(!t || t === 'NoData') return null; const n = Number(t); return isFinite(n) ? n : null; };
    // precipitation from the 1991-2020 service, temperatures from the 1981-2010 one; neither waits on the other
    const pptUrl = PRISM_PPT_URL + '/identify?' + new URLSearchParams({
      geometry: JSON.stringify({x: lon, y: lat, spatialReference: {wkid: 4326}}),
      geometryType: 'esriGeometryPoint', returnGeometry: 'false', f: 'json'});
    const tmpUrl = PRISM_MAP_URL + '/identify?' + new URLSearchParams({geometry: JSON.stringify({x: lon, y: lat}),
      geometryType: 'esriGeometryPoint', sr: '4326', layers: 'all:2,3,4', tolerance: '2',
      mapExtent: [lon - .1, lat - .1, lon + .1, lat + .1].join(','), imageDisplay: '256,256,96',
      returnGeometry: 'false', f: 'json'});
    const [pr, tr] = await Promise.allSettled([
      retry1(async () => (await fetchT(pptUrl, null, 25000)).json()),
      retry1(async () => (await fetchT(tmpUrl, null, 25000)).json())]);
    // Each source is reported on its own. If one doesn't answer, say so rather than leaving its line out: a missing line
    // reads as "no rain here", which is the one thing it must not mean.
    const out = {pptFailed: false, tempFailed: false};
    if(pr.status === 'fulfilled' && pr.value && !pr.value.error) out.ppt = num(pr.value.value);
    else out.pptFailed = true;
    if(tr.status === 'fulfilled' && tr.value && !tr.value.error){
      (tr.value.results || []).forEach(r => {
        const n = num((r.attributes || {})['Pixel Value']);
        if(n != null) out[r.layerId === 2 ? 'tmin' : r.layerId === 3 ? 'tmean' : 'tmax'] = n;
      });
    } else out.tempFailed = true;
    return out;
  })();
  prismPtCache.set(key, pr); pr.catch(() => prismPtCache.delete(key));
  return pr;
}
// Which agency manages the surface at a point. The tiles leave private land blank, but this still answers "Private" there,
// which is a real answer and better than silence.
const smaCache = new Map();
function smaSample(lat, lon){
  const key = lat.toFixed(4) + ',' + lon.toFixed(4);
  if(smaCache.has(key)) return smaCache.get(key);
  const pr = (async () => {
    const url = SMA_URL + '/identify?' + new URLSearchParams({geometry: JSON.stringify({x: lon, y: lat}),
      geometryType: 'esriGeometryPoint', sr: '4326', layers: 'all:1', tolerance: '2',
      mapExtent: [lon - .05, lat - .05, lon + .05, lat + .05].join(','), imageDisplay: '256,256,96',
      returnGeometry: 'false', f: 'json'});
    const j = await retry1(async () => (await fetchT(url, null, 25000)).json());
    if(j && j.error) throw new Error(j.error.message || 'error');
    const a = ((j.results || [])[0] || {}).attributes || {};
    const val = v => { const t = String(a[v] == null ? '' : a[v]).trim(); return !t || t === 'Null' || t === 'NULL' ? '' : t; };
    return {agency: val('ADMIN_AGENCY_CODE'), dept: val('ADMIN_DEPT_CODE'), unit: val('ADMIN_UNIT_NAME'), state: val('ADMIN_ST')};
  })();
  smaCache.set(key, pr); pr.catch(() => smaCache.delete(key));
  return pr;
}
// FEMA answers what flood zones cover a point; -9999 and 'Null' are its way of saying a value was not set
const fldCache = new Map();
let fldBusy = 0;   // FEMA matches within a few pixels of the click, so zoomed out it tests a lot of ground and can be slow
const fldKey = (lat, lon) => lat.toFixed(4) + ',' + lon.toFixed(4);   // about 11 m, so a small pointer move reuses the answer
const fldPending = (lat, lon) => fldCache.has(fldKey(lat, lon));
function fldSample(lat, lon){
  const key = fldKey(lat, lon);
  if(fldCache.has(key)) return fldCache.get(key);
  const b = S.map.getBounds(), sz = S.map.getSize();
  const pr = (async () => {
   fldBusy++;
   try{
    const url = NFHL_URL + '/identify?' + new URLSearchParams({geometry: JSON.stringify({x: lon, y: lat}),
      geometryType: 'esriGeometryPoint', sr: '4326', layers: 'all:28', tolerance: '2',
      mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','),
      imageDisplay: sz.x + ',' + sz.y + ',96', returnGeometry: 'false', f: 'json'});
    // zoomed right out this has been measured at over 20 s, so the limit is generous; the popup shows it is reading
    const j = await retry1(async () => (await fetchT(url, null, 45000)).json());
    if(j && j.error) throw new Error(j.error.message || 'error');
    const seen = new Set(), out = [];
    (j.results || []).forEach(r => {
      const a = r.attributes || {}, val = v => { const t = String(a[v] == null ? '' : a[v]).trim();
        return !t || t === 'Null' || t === '-9999' || t === 'NULL' ? '' : t; };
      const z = val('FLD_ZONE'), sub = val('ZONE_SUBTY'), k = z + '|' + sub;
      if(!z || seen.has(k)) return; seen.add(k);
      out.push({zone: z, sub, sfha: val('SFHA_TF') === 'T', bfe: val('STATIC_BFE'), depth: val('DEPTH'),
        datum: val('V_DATUM'), unit: val('LEN_UNIT')});
    });
    return out;
   } finally { fldBusy--; }
  })();
  fldCache.set(key, pr); pr.catch(() => fldCache.delete(key));
  return pr;
}


// ---- what the hazard layers say at one spot -----------------------------------------------------------------------------
// Hovering gives the short version, clicking the full one. Both are read from the agencies live, so each says plainly when a
// service didn't answer rather than leaving a blank that could be read as "no hazard".
let hazTok = 0;
async function hazardHover(ll){
  const tok = ++hazTok, z = S.map.getZoom(), parts = [];
  if(S.f.lay.whp){
    try{ const r = await whpSample(ll.lat, ll.lng, 3); const nm = whpName(r.at);
      parts.push(`<b>${tx('Wildfire hazard', 'Peligro de incendio')}:</b> ` + (nm || tx('no rating here', 'sin clasificación aquí')));
    }catch(e){ parts.push(`<b>${tx('Wildfire hazard', 'Peligro de incendio')}:</b> ` + tx('not reachable', 'no disponible')); }
  }
  if(S.f.lay.prismppt || S.f.lay.prismtemp){
    try{ const c = await prismSample(ll.lat, ll.lng), bits = [];
      if(S.f.lay.prismppt) bits.push(c.pptFailed ? tx('rain n/a', 'lluvia n/d') : c.ppt == null ? tx('no rain value', 'sin valor de lluvia') : fmt(Math.round(c.ppt * 10) / 10) + ' ' + tx('in a year', 'pulg al año'));
      if(S.f.lay.prismtemp) bits.push(c.tempFailed ? tx('temp n/a', 'temp n/d') : c.tmean == null ? tx('no temp value', 'sin valor de temp') : fmt(c.tmean) + ' °F');
      parts.push(`<b>${tx('PRISM', 'PRISM')}:</b> ` + bits.join(' · '));
    }catch(e){ parts.push(`<b>${tx('PRISM', 'PRISM')}:</b> ` + tx('not reachable', 'no disponible')); }
  }
  if(S.f.lay.publands){
    try{ const m = await smaSample(ll.lat, ll.lng);
      parts.push(`<b>${tx('Public land', 'Terreno público')}:</b> ` +
        (m.agency ? esc(smaName(m.agency)) : tx('not in the layer', 'no está en la capa')));
    }catch(e){ parts.push(`<b>${tx('Public land', 'Terreno público')}:</b> ` + tx('not reachable', 'no disponible')); }
  }
  if(S.f.lay.flood && (fldPending(ll.lat, ll.lng) || fldBusy < 2)){
    try{ const f = await fldSample(ll.lat, ll.lng), span = clickSpanM(ll.lat);
      const names = f.slice(0, 4).map(x => esc(x.zone)).join(', ') + (f.length > 4 ? ' +' + (f.length - 4) : '');
      parts.push(`<b>${tx('Flood zone', 'Zona de inundación')}:</b> ` + (f.length ? names : tx('none mapped here', 'ninguna mapeada aquí')) +
        (f.length && span > 200 ? ` <small>${tx('within', 'dentro de')} ${fmtLen(span)}</small>` : ''));
    }catch(e){ parts.push(`<b>${tx('Flood zone', 'Zona de inundación')}:</b> ` + tx('not reachable', 'no disponible')); }
  }
  if(tok !== hazTok || !parts.length) return;   // the pointer has moved on
  if(!S.rastTip) S.rastTip = L.tooltip({direction: 'top', offset: [0, -4], className: 'sws-rast-tip', opacity: .97});
  S.rastTip.setLatLng(ll).setContent(parts.join('<br>') + `<span class="tip-more">${tx('click for more', 'clic para más')}</span>`);
  S.map.openTooltip(S.rastTip);
}
async function hazardPopup(ll){
  const pop = L.popup({className: 'sws-pop', maxWidth: 320, autoPan: true}).setLatLng(ll)
    .setContent(`<div class="pop-load">${tx('Reading the hazard layers…', 'Leyendo las capas de peligro…')}</div>`).openOn(S.map);
  const out = [];
  if(S.f.lay.whp){
    out.push(`<div class="pop-h">${tx('Wildfire hazard potential', 'Potencial de peligro de incendio')}</div>`);
    try{
      const r = await whpSample(ll.lat, ll.lng, 21), nm = whpName(r.at), rated = r.total - r.blank;
      out.push(`<div class="pop-row"><b>${tx('At this point', 'En este punto')}:</b> ` +
        (nm ? esc(nm) : tx('no rating — town, open water or farmland', 'sin clasificación — pueblo, agua o tierra de cultivo')) + '</div>');
      if(rated){
        const rows = WHP_CLASSES.map(([en, es], k) => [tx(en, es), r.tally[k]]).filter(x => x[1])
          .map(([n2, c]) => `${esc(n2)} ${Math.round(c / rated * 100)}%`);
        out.push(`<div class="pop-row">${tx('Within', 'Dentro de')} ${fmt(r.metres)} m: ${rows.join(', ')}</div>`);
      }
      if(r.blank) out.push(`<div class="pop-note">${Math.round(r.blank / r.total * 100)}% ${tx('of the ground in that box carries no rating, so read the point together with what is around it.', 'del terreno en esa caja no lleva clasificación, así que lea el punto junto con lo que lo rodea.')}</div>`);
      out.push(`<div class="pop-note">${tx('USDA Forest Service, Wildfire Risk to Communities 2024.', 'Servicio Forestal del USDA, Wildfire Risk to Communities 2024.')}</div>`);
    }catch(e){ out.push(`<div class="pop-row">${tx('The wildfire service did not answer.', 'El servicio de incendios no respondió.')}</div>`); }
  }
  if(S.f.lay.prismppt || S.f.lay.prismtemp){
    out.push(`<div class="pop-h">${tx('Climate here (PRISM 30-year average)', 'Clima aquí (promedio de 30 años de PRISM)')}</div>`);
    try{
      const c = await prismSample(ll.lat, ll.lng);
      if(c.pptFailed) out.push(`<div class="pop-row"><b>${tx('Precipitation', 'Precipitación')}:</b> ${tx('the 1991–2020 service did not answer', 'el servicio 1991–2020 no respondió')}</div>`);
      else if(c.ppt == null) out.push(`<div class="pop-row"><b>${tx('Precipitation', 'Precipitación')}:</b> ${tx('no value at this point', 'sin valor en este punto')}</div>`);
      if(c.tempFailed) out.push(`<div class="pop-row"><b>${tx('Temperature', 'Temperatura')}:</b> ${tx('the 1981–2010 service did not answer', 'el servicio 1981–2010 no respondió')}</div>`);
      else if(c.tmean == null) out.push(`<div class="pop-row"><b>${tx('Temperature', 'Temperatura')}:</b> ${tx('no value at this point', 'sin valor en este punto')}</div>`);
      if(c.ppt != null) out.push(`<div class="pop-row"><b>${tx('Precipitation', 'Precipitación')}:</b> ${fmt(Math.round(c.ppt * 10) / 10)} ${tx('inches a year', 'pulgadas al año')} <span class="pop-sub">(1991–2020)</span></div>`);
      if(c.tmean != null) out.push(`<div class="pop-row"><b>${tx('Temperature', 'Temperatura')}:</b> ${fmt(c.tmean)} °F ${tx('average', 'promedio')}` +
        (c.tmin != null && c.tmax != null ? ` ${fmt(c.tmin)}–${fmt(c.tmax)} °F` : '') + ` <span class="pop-sub">(1981–2010)</span></div>`);
      out.push(`<div class="pop-note">${tx('PRISM Climate Group, Oregon State University. Precipitation is the current 1991–2020 normals through Portland State for the USDA-NRCS; temperature is still 1981–2010 through NM EMNRD. The precipitation chart on a system\'s page uses PRISM too, as a yearly series back to 1895.', 'PRISM Climate Group, Universidad Estatal de Oregón. La precipitación son las normales actuales 1991–2020 a través de Portland State para el USDA-NRCS; la temperatura sigue siendo 1981–2010 a través de NM EMNRD. La gráfica de precipitación en la página de un sistema también usa PRISM, como serie anual desde 1895.')}</div>`);
    }catch(e){ out.push(`<div class="pop-row">${tx('The PRISM service did not answer.', 'El servicio de PRISM no respondió.')}</div>`); }
  }
  if(S.f.lay.publands){
    out.push(`<div class="pop-h">${tx('Public lands', 'Terrenos públicos')}</div>`);
    try{
      const m = await smaSample(ll.lat, ll.lng);
      if(!m.agency) out.push(`<div class="pop-row">${tx('This point is not in the layer.', 'Este punto no está en la capa.')}</div>`);
      else {
        out.push(`<div class="pop-row"><b>${esc(smaName(m.agency))}</b></div>`);
        if(m.unit) out.push(`<div class="pop-sub">${esc(m.unit)}</div>`);
        if(m.dept && m.dept !== m.agency && m.dept !== 'PVT') out.push(`<div class="pop-row">${tx('Department', 'Departamento')}: ${esc(m.dept)}</div>`);
        if(String(m.agency).toUpperCase() === 'PVT') out.push(`<div class="pop-note">${tx('Private land is not drawn on the map, but a click still reports it.', 'El terreno privado no se dibuja en el mapa, pero un clic aún lo informa.')}</div>`);
      }
      out.push(`<div class="pop-note">${tx('BLM national Surface Management Agency layer.', 'Capa nacional de Agencia de Administración de Superficie de la BLM.')}</div>`);
    }catch(e){ out.push(`<div class="pop-row">${tx('The BLM service did not answer.', 'El servicio de la BLM no respondió.')}</div>`); }
  }
  if(S.f.lay.flood){
    out.push(`<div class="pop-h">${tx('Flood hazard (FEMA)', 'Peligro de inundación (FEMA)')}</div>`);
    try{
      const f = await fldSample(ll.lat, ll.lng), span = clickSpanM(ll.lat);
      if(!f.length) out.push(`<div class="pop-row">${tx('No flood zone mapped at this point. Where FEMA has not studied an area, that is not the same as low risk.', 'Ninguna zona de inundación mapeada en este punto. Donde FEMA no ha estudiado un área, eso no es lo mismo que riesgo bajo.')}</div>`);
      else if(span > 200) out.push(`<div class="pop-note">${tx(`At this zoom the click covers about ${fmtLen(span)} of ground, so every zone inside it is listed. Zoom in to read the zone at one point.`, `A este nivel el clic abarca unos ${fmtLen(span)} de terreno, así que se listan todas las zonas dentro de él. Acerque para leer la zona en un solo punto.`)}</div>`);
      f.slice(0, 8).forEach(x => {
        out.push(`<div class="pop-row"><b>${tx('Zone', 'Zona')} ${esc(x.zone)}</b>${x.sfha ? ' · ' + tx('Special Flood Hazard Area', 'Área Especial de Peligro de Inundación') : ''}</div>`);
        if(x.sub) out.push(`<div class="pop-sub">${esc(x.sub)}</div>`);
        if(x.bfe) out.push(`<div class="pop-row">${tx('Base flood elevation', 'Elevación base de inundación')}: ${esc(x.bfe)}${x.unit ? ' ' + esc(x.unit.toLowerCase()) : ''}${x.datum ? ' ' + esc(x.datum) : ''}</div>`);
        if(x.depth) out.push(`<div class="pop-row">${tx('Depth', 'Profundidad')}: ${esc(x.depth)}${x.unit ? ' ' + esc(x.unit.toLowerCase()) : ''}</div>`);
        const t = fldZoneTxt(x.zone); if(t) out.push(`<div class="pop-note">${esc(t)}</div>`);
      });
      if(f.length > 8) out.push(`<div class="pop-note">${tx(`and ${f.length - 8} more inside the click.`, `y ${f.length - 8} más dentro del clic.`)}</div>`);
    }catch(e){ out.push(`<div class="pop-row">${tx('The FEMA service did not answer.', 'El servicio de FEMA no respondió.')}</div>`); }
  }
  if(pop.isOpen()) pop.setContent(out.join('') || `<div class="pop-row">${tx('Nothing to read here.', 'Nada que leer aquí.')}</div>`);
}

async function renderLayers(){
  const g = S.layers.ref0, token = (S.layToken = (S.layToken || 0) + 1); g.clearLayers();
  $('map-legend').classList.toggle('all-on', !!S.f.lay.all);
  const ink = cssv('--ink-2'), muted = cssv('--muted'), accent = cssv('--accent');
  const set = layNote;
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
  // layers from the Public Water Data Catalog, read live
  const NMEDS = 'https://mercator.env.nm.gov/server/rest/services/', OSES = 'https://services2.arcgis.com/qXZbWTdPDbTjl7Dy/arcgis/rest/services/';
  const gq = (base, fields, where) => base + '/query?' + new URLSearchParams({where: where || '1=1', outFields: fields, geometry: '-109.1,31.3,-103,37.1', geometryType: 'esriGeometryEnvelope', inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects', outSR: '4326', f: 'geojson', geometryPrecision: '4'});
  const yr = new Date().getFullYear();
  const CAT = {
    fires: {urls: [...Array.from({length: 6}, (_, i) => yr - 5 + i).filter(y => y >= 2000 && y < yr).map(y => gq(NMEDS + 'nifc/historic_wildfires/MapServer/' + (y - 2000), 'name,year,acres')),
                   gq(NMEDS + 'nifc/active_fire_perimeters/MapServer/0', 'POLY_INCIDENTNAME,POLY_DATECURRENT,POLY_GISACRES')],
      style: {color: '#c2410c', weight: 1, fillColor: '#ea580c', fillOpacity: .18}, tip: p => p.name ? `${p.name} ${p.year || ''}${p.acres ? ' · ' + fmt(p.acres) + ' acres' : ''}` : `${p.POLY_INCIDENTNAME || 'Fire'} (current${p.POLY_DATECURRENT ? ', ' + String(p.POLY_DATECURRENT).slice(0, 10) : ''})`,
      pop: p => { const cur = !p.name, nm = cur ? (p.POLY_INCIDENTNAME || tx('Fire', 'Incendio')) : p.name, ac = cur ? p.POLY_GISACRES : p.acres;
        return `<b>${esc(nm)}</b><div class="pop-sub">${cur ? tx('Burning now', 'Activo ahora') : tx('Fire perimeter', 'Perímetro de incendio') + (p.year ? ' · ' + esc(p.year) : '')}</div>` +
          (ac ? `<div class="pop-row">${fmt(ac)} ${tx('acres', 'acres')}</div>` : '') +
          (cur && p.POLY_DATECURRENT ? `<div class="pop-row">${tx('As of', 'Al')} ${esc(String(p.POLY_DATECURRENT).slice(0, 10))}</div>` : '') +
          `<div class="pop-note">${tx('A burned watershed can send ash and sediment into a water source for years afterwards.', 'Una cuenca quemada puede enviar ceniza y sedimento a una fuente de agua por años.')}</div>`; }},
    colonias: {urls: [gq(NMEDS + 'hud/colonias/MapServer/0', 'COLONIA,COUNTY,WATER,SEWER')], style: {color: '#7c3aed', weight: 1, fillColor: '#8b5cf6', fillOpacity: .15},
      tip: p => `${p.COLONIA || 'Colonia'} · ${p.COUNTY || ''}${p.WATER ? ' · water ' + p.WATER : ''}${p.SEWER ? ' · sewer ' + p.SEWER : ''}`,
      pop: p => `<b>${esc(p.COLONIA || 'Colonia')}</b>` + (p.COUNTY ? `<div class="pop-sub">${esc(p.COUNTY)}${tx(' County', '')}</div>` : '') +
        (p.WATER ? `<div class="pop-row">${tx('Water service', 'Servicio de agua')}: ${esc(p.WATER)}</div>` : '') +
        (p.SEWER ? `<div class="pop-row">${tx('Sewer service', 'Servicio de drenaje')}: ${esc(p.SEWER)}</div>` : '') +
        `<div class="pop-note">${tx('Colonias qualify for set-aside infrastructure funding (Colonias Infrastructure Fund, USDA, CDBG).', 'Las colonias califican para fondos reservados de infraestructura (Colonias Infrastructure Fund, USDA, CDBG).')}</div>`},
    // RCAC maps each regionalization effort as its own layer (0-22 today), so the layer asks all of them and merges.
    // If RCAC adds one it simply won't be drawn until the count here is raised.
    regional: {urls: Array.from({length: 23}, (_, i) => gq(RCAC_REG + '/' + i, 'Water_Syst,PublicSyst,Sys_Type,CITY')),
      style: {color: '#0f766e', weight: 1.4, dashArray: '5 3', fillColor: '#14b8a6', fillOpacity: .12},
      tip: p => `${p.PublicSyst || 'Regionalization'}${p.CITY ? ' · ' + p.CITY : ''}`,
      pop: p => `<b>${esc(p.PublicSyst || tx('Regionalization effort', 'Esfuerzo de regionalización'))}</b>` +
        `<div class="pop-sub">${tx('RCAC regionalization effort', 'Esfuerzo de regionalización de RCAC')}${p.CITY ? ' · ' + esc(p.CITY) : ''}</div>` +
        (p.Water_Syst ? `<div class="pop-row">${tx('Public water system', 'Sistema público de agua')}: <b>${esc(p.Water_Syst)}</b>${(() => {
          const sys = S.byId && S.byId.get(String(p.Water_Syst).toUpperCase());
          return sys ? ` · ${esc(sys.name)}` : ' · ' + tx('not in this tool\'s list', 'no está en la lista de esta herramienta'); })()}</div>` : '') +
        (p.Sys_Type ? `<div class="pop-row">${tx('Type', 'Tipo')}: ${esc(p.Sys_Type)}</div>` : '') +
        `<div class="pop-note">${tx('Systems joining up to share an operator, a source, billing or a board. RCAC\'s own layer; the PWS ID is as RCAC records it.', 'Sistemas que se unen para compartir un operador, una fuente, la facturación o una junta. Capa propia de RCAC; el ID de PWS es el que RCAC registra.')}</div>`},
    basins: {urls: [gq(OSES + 'DeclaredGroundwaterBasins/FeatureServer/0', 'Basin,basin_desc')], style: {color: '#0e7490', weight: 1.2, fill: false, opacity: .8}, tip: p => (p.basin_desc || p.Basin || '') + ' Basin (OSE declared)',
      pop: p => `<b>${esc(p.basin_desc || p.Basin || tx('Declared basin', 'Cuenca declarada'))}</b><div class="pop-sub">${tx('OSE declared groundwater basin', 'Cuenca de agua subterránea declarada por la OSE')}</div>` +
        `<div class="pop-note">${tx('Inside a declared basin a new well, or a change to an existing one, needs a permit from the State Engineer.', 'Dentro de una cuenca declarada, un pozo nuevo, o un cambio a uno existente, necesita un permiso del Ingeniero Estatal.')}</div>`},
    regs: {urls: [gq(OSES + 'WaterRight_Regulations/FeatureServer/0', 'Name,reg_type,effect_date')], style: {color: '#b45309', weight: 1, dashArray: '4 3', fillColor: '#f59e0b', fillOpacity: .08}, tip: p => `${p.Name || 'Regulation area'}${p.reg_type ? ' · ' + p.reg_type : ''}`,
      pop: p => `<b>${esc(p.Name || tx('Regulation area', 'Área con reglas'))}</b>` + (p.reg_type ? `<div class="pop-sub">${esc(p.reg_type)}</div>` : '') +
        (p.effect_date ? `<div class="pop-row">${tx('In effect from', 'En vigor desde')} ${esc(String(p.effect_date).slice(0, 10))}</div>` : '') +
        `<div class="pop-note">${tx('OSE rules here limit new appropriations and transfers of water rights.', 'Las reglas de la OSE aquí limitan las nuevas apropiaciones y transferencias de derechos de agua.')}</div>`}
  };
  for(const [k, c] of Object.entries(CAT)){
    if(!S.f.lay[k]){ set(k); continue; }
    set(k, '(loading…)');
    const res = await Promise.allSettled(c.urls.map(u => geo(u))); if(token !== S.layToken) return;
    let n = 0;
    res.forEach(r => { if(r.status !== 'fulfilled') return; n += (r.value.features || []).length;
      L.geoJSON(r.value, {pane: 'refPane', style: c.style, onEachFeature: (f, l) => {
        const pr = f.properties || {};
        l.bindTooltip(esc(c.tip(pr)) + (c.pop ? '<span class="tip-more">' + tx('click for more', 'clic para más') + '</span>' : ''), {sticky: true});
        if(c.pop) l.bindPopup(() => c.pop(pr), {className: 'sws-pop', maxWidth: 300, autoPan: true});
      }}).addTo(g); });
    set(k, res.every(r => r.status !== 'fulfilled') ? '(not reachable)' : '(' + n.toLocaleString() + ')');
  }
  renderRasters();
  renderWellsLayer();
}
// the wells within the chosen distance of the listed systems' supply wells (all of them, counted or not), redrawn when the distance,
// the year or the systems listed change
function renderWellsLayer(){
  const g = S.layers.wells, el = $('lay-n-wells');
  if(!S.f.lay.wells){ g.clearLayers(); S.wellsKey = null; if(el) el.textContent = ''; return; }
  const radM = S.f.radius * 1609.344, key = [S.f.radius, S.f.since, S.rows.map(s => s.id).join()].join('|'); if(key === S.wellsKey) return; S.wellsKey = key;
  const keep = new Set(); S.rows.forEach(s => { s.own.forEach(o => keep.add(o[0])); s.near.forEach(o => { if(o[1] <= radM) keep.add(o[0]); }); });
  g.clearLayers(); let n = 0;
  keep.forEach(i => { const r = S.wl[i], recent = lastYr(i) >= S.f.since; n += recent;
    const mk = new TriMarker([r[3], r[4]], recent ? {radius: 3.4, color: MAPC.edge, weight: .6, fillColor: MAPC.near, fillOpacity: .9} : {radius: 2.6, stroke: false, fillColor: MAPC.old, fillOpacity: .7});
    mk.bindTooltip(`<b>${esc(r[2])}</b> · ${esc(r[0])}${r[12] ? '<br>Also recorded as ' + r[12].map(t => esc(t[0] + ' ' + t[2])).join(', ') + ' (one well)' : ''}<br>Water levels ${r[7].slice(0, 4)}–${r[8].slice(0, 4)}, ${r[6]} readings`); mk.addTo(g); });
  if(el) el.textContent = ` (${keep.size.toLocaleString()} within ${S.f.radius} mi; ${n.toLocaleString()} measured since ${S.f.since})`;
}
function renderMapSystems(){
  S.layers.sys.clearLayers(); renderWellsLayer();
  const key = $('lg-key'); if(key){ key.innerHTML = legendKey(); wireLegendSections(key); }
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
    mk.bindTooltip(`<b>${esc(s.name)}</b><br>${fmt(s.pop)} people · ${s._mon === 'own' ? 'water levels measured in a supply well' : s._mon === 'near' ? 'no supply well measured; nearest other well ' + dist(s._nearest[1]) : gapTxt(s)}`);
    mk.on('click', () => { if(!S.drawing) select(s.id); }); mk.addTo(S.layers.sys); });
}

// ---- layout: the left drawer chooses, the right drawer shows; both resize and hide (sizes remembered; double-click a handle to reset)
const SYS_TABS = ['overview', 'levels', 'drought', 'pumping', 'support'];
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
  const view0 = store.get('swsView', 'both');   // read first: shut() below saves the view it finds
  if(store.get('swsSideShut', false)) shut('side', true); if(store.get('swsPanelShut', false)) shut('panel', true);
  if(view0 === 'data') setView('data');
  S.viewReady = true; syncView();   // from here on, the view is saved as it changes
  document.querySelectorAll('#side .dtab').forEach(b => b.addEventListener('click', () => sideTab(b.dataset.pane)));
  document.querySelectorAll('#panel-tabs .dtab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.pane)));
  sideTab(store.get('swsSideTab', 'area'));
  document.querySelectorAll('#mnav button').forEach(b => b.addEventListener('click', () => mview(b.dataset.view)));
  chartSize(); mview(store.get('swsMView', 'map'), true);
  if(COMPACT_MQ){ const onMq = () => { chartSize(); if(S.sel) renderDetail(); if(compact()){ mview(S.mview || 'map'); requestAnimationFrame(() => S.map && S.map.invalidateSize({pan: false})); } else { document.body.classList.remove('more-open'); requestAnimationFrame(resizeCharts); } };
    COMPACT_MQ.addEventListener ? COMPACT_MQ.addEventListener('change', onMq) : COMPACT_MQ.addListener(onMq); }
  // the ⋯ menu (phones): copy link, reset all
  const more = $('more-toggle'), closeMore = () => { document.body.classList.remove('more-open'); more.setAttribute('aria-expanded', 'false'); };
  more.addEventListener('click', e => { e.stopPropagation(); const on = document.body.classList.toggle('more-open'); more.setAttribute('aria-expanded', String(on)); });
  document.addEventListener('click', e => { if(document.body.classList.contains('more-open') && (!e.target.closest('#top-acts') || e.target.closest('button'))) closeMore(); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') closeMore(); });
  $('pk-open').addEventListener('click', () => mview('panel'));
  $('pk-close').addEventListener('click', () => clearSel());
  let rt = null; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { clampW(); resizeCharts(); }, 120); });
}
// phones and narrow tablets (the CSS breakpoint): one view at a time, chosen in the bar at the bottom
const COMPACT_MQ = window.matchMedia ? matchMedia('screen and (max-width: 900px)') : null;
const compact = () => !!(COMPACT_MQ && COMPACT_MQ.matches);
function chartSize(){ const c = compact(); Chart.defaults.font.size = c ? 11 : 12; Chart.defaults.plugins.legend.labels.padding = c ? 6 : 10; }
function mview(v, force){
  if(!force && !compact()) return;
  if(!['side', 'map', 'panel'].includes(v)) v = 'map';
  S.mview = v; store.set('swsMView', v);
  ['side', 'map', 'panel'].forEach(k => document.body.classList.toggle('mv-' + k, k === v));
  document.querySelectorAll('#mnav button').forEach(b => { if(b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.body.classList.remove('more-open'); $('more-toggle').setAttribute('aria-expanded', 'false');
  if(v === 'map' && S.map) requestAnimationFrame(() => S.map.invalidateSize({pan: false}));
  if(v === 'panel') requestAnimationFrame(() => { resizeCharts(); tabIntoView(); });
}
// the data dates under the ⋯ menu (phones): the data file and this week's Drought Monitor
function menuNote(){ const m = $('menu-data'); if(m) m.innerHTML = $('pill-data').innerHTML + '<br>' + $('pill-dm').innerHTML; }
function tabIntoView(){
  const b = document.querySelector('#panel-tabs .dtab.active'), box = b && b.parentElement; if(!box || box.scrollWidth <= box.clientWidth) return;
  const l = b.offsetLeft - box.offsetLeft, r = l + b.offsetWidth;
  if(l < box.scrollLeft) box.scrollLeft = l - 8; else if(r > box.scrollLeft + box.clientWidth) box.scrollLeft = r - box.clientWidth + 8;
}
// the selected system at the foot of the map (phones): its name, and Details to open its tabs
function renderPeek(){
  const sys = S.sel && S.byId.get(S.sel); document.body.classList.toggle('has-sel', !!sys); if(!sys) return;
  $('pk-name').textContent = sys.name;
  $('pk-sub').textContent = `${fmt(sys.pop)} people · ${sys._mon === 'own' ? 'supply well measured' : sys._mon === 'near' ? 'nearby well ' + dist(sys._nearest[1]) : (sys._recentOut && sys._recentOut.length ? 'no counted well; ' + sys._recentOut.length + ' measured of another depth or unit' : 'nothing measured within ' + S.f.radius + ' mi')}`;
}
function shut(which, on){
  if(which === 'panel' && on) document.body.classList.remove('v-data');   // hiding the data panel can't leave the map hidden too
  document.body.classList.toggle(which + '-shut', on); $(which + '-show').classList.toggle('hidden', !on);
  store.set(which === 'side' ? 'swsSideShut' : 'swsPanelShut', on); if(!on) requestAnimationFrame(resizeCharts);
  syncView();
}
// the layout on a computer, like the Hydrograph Explorer: Map (the map takes the width), Data (the data panel takes the width) or
// Side by side. The left panel for choosing systems stays in all three. Phones use the bottom bar instead.
function viewNow(){ return document.body.classList.contains('v-data') ? 'data' : document.body.classList.contains('panel-shut') ? 'map' : 'both'; }
function syncView(){ const v = viewNow(); document.querySelectorAll('#view-switch button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v))); if(S.viewReady) store.set('swsView', v); }
function setView(v){
  if(!['map', 'data', 'both'].includes(v)) v = 'both';
  document.body.classList.toggle('v-data', v === 'data'); shut('panel', v === 'map');
  requestAnimationFrame(() => { if(S.map) S.map.invalidateSize(); resizeCharts(); });
}
function sideTab(k){
  if(k !== 'filters') k = 'area';
  document.querySelectorAll('#side .dtab').forEach(b => { b.classList.toggle('active', b.dataset.pane === k); b.setAttribute('aria-selected', String(b.dataset.pane === k)); });
  document.querySelectorAll('#side .dpane').forEach(p => { p.hidden = p.dataset.pane !== k; }); store.set('swsSideTab', k);
}
function setTab(k){
  if(k !== 'list' && k !== 'summary' && !SYS_TABS.includes(k)) k = 'list';
  S.tab = k; if(SYS_TABS.includes(k)) store.set('swsTab', k);
  document.querySelectorAll('#panel-tabs .dtab').forEach(b => { b.classList.toggle('active', b.dataset.pane === k); b.setAttribute('aria-selected', String(b.dataset.pane === k)); });
  document.querySelectorAll('#panel-body .dpane').forEach(p => { p.hidden = p.dataset.pane !== k; });
  if(document.body.classList.contains('panel-shut')) shut('panel', false);
  requestAnimationFrame(resizeCharts);
  if(k === 'list'){ const tr = document.querySelector('#list tr.cur'); if(tr) tr.scrollIntoView({block: 'nearest'}); }
  if(k === 'summary') renderSummary();
  requestAnimationFrame(tabIntoView);   // only scrolls when the tabs don't all fit (phones, mid-size screens)
}
function resizeCharts(){ Object.values(Chart.instances || {}).forEach(c => { try{ c.resize(); }catch(e){} }); }

// ---- readings of one water-level well (live) -----------------------------------------------------------------------------------
// one request per well, shared by the system page and the list's status column; a failure is not kept, so it can be tried again
function readingsOf(i){
  if(!S.readingsP.has(i)){ const p = loadReadings(i); S.readingsP.set(i, p); p.catch(() => S.readingsP.delete(i)); }
  return S.readingsP.get(i);
}
// a well recorded under more than one source (merged by the build: within 10 m, same depth) is read from every record; a reading that
// two sources both carry (same day, same value) is kept once
async function loadReadings(i){
  const w = WL(i), recs = [[w.source, w.id], ...w.twins.map(t => [t[0], t[1]])];
  const all = (await Promise.all(recs.map(([src, id]) => loadRecord(src, id)))).flat();
  all.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  const day = new Map(), out = all.filter(r => { const L = day.get(r.d) || []; if(L.some(o => o.s !== r.s && Math.abs(o.v - r.v) <= 0.05)) return false; L.push(r); day.set(r.d, L); return true; });   // only across sources
  markPumped(out); return out;
}
async function loadRecord(source, id){
  const w = {source, id}, out = [];
  for(let off = 0; ; off += 10000){
    const p = new URLSearchParams({f: 'json', source: w.source, id: w.id, limit: 10000, offset: off, skipGeometry: 'true', properties: 'date_measured,parameter_value,parameter_name,qualifier,approval_status_normalized'});
    let j = null, err = null;
    for(const b of NMW.API_BASES){ try{ j = await (await fetchT(`${b}/collections/nm_waterlevels_timeseries/items?${p}`)).json(); break; }catch(e){ err = e; } }
    if(!j) throw err;
    (j.features || []).forEach(f => { const q = f.properties, raw = q.parameter_value, v = +raw, d = String(q.date_measured || '').slice(0, 10);
      // as tools/build_levels.py: depth to water only, a real number (an empty value is not 0 ft), not deeper than 3,000 ft
      // (water above land surface, a negative depth, is kept: flowing and artesian wells; a wrong one is caught as a jump)
      if(raw == null || raw === '' || (q.parameter_name != null && q.parameter_name !== 'depth_to_water_below_ground_surface')) return;
      if(NMW.isPlausibleDepth(v) && /^\d{4}-\d\d-\d\d$/.test(d)) out.push({d, v, q: q.qualifier || '', a: q.approval_status_normalized || '', s: source}); });
    if((j.features || []).length < 10000) break;
  }
  return out;
}
// Readings left out (the shared rules, nm-water-methods.js, used by every app):
//  flagQ  a pumping / affected qualifier (NMW.isDisturbed: "not affected" does not count);
//  flagJ  far from the well's own neighbouring readings (NMW.jumpFlags, the File Checker's rule: more than max(15 ft, 8 robust
//         SDs) from the median of readings within a year either side; wells with 8+ readings) - this is what catches a wrong
//         negative (above-land-surface) depth, which is otherwise kept;
//  flagP  more than PUMP_FT ft (and 4 robust SDs) below the median of the well's winter readings (Nov-Feb) in the five years around.
function markPumped(rs){
  rs.forEach(r => { r.y = +r.d.slice(0, 4); r.m = +r.d.slice(5, 7); r.flagQ = NMW.isDisturbed(r.q); });
  const keep = rs.filter(r => !r.flagQ), J = NMW.jumpFlags(keep.map(r => Date.parse(r.d) / 864e5), keep.map(r => r.v));
  keep.forEach((r, i) => { r.flagJ = !!J[i]; });
  const P = NMW.pumpedFlags(rs.map(r => r.y), rs.map(r => r.m), rs.map(r => r.v), rs.map(r => r.flagQ || r.flagJ));
  rs.forEach((r, i) => { r.flagP = !!P[i] || !!r.flagJ; });   // a jump is left out with the pumped readings (and shown the same way)
}
function monthly(rs, dropPumped){
  const by = new Map();
  rs.forEach(r => { if(dropPumped && (r.flagQ || r.flagP)) return; const k = r.y * 12 + r.m - 1; let c = by.get(k); if(!c){ c = {y: r.y, m: r.m, sum: 0, n: 0, last: r.d}; by.set(k, c); } c.sum += r.v; c.n++; if(r.d > c.last) c.last = r.d; });
  return [...by.values()].sort((a, b) => a.y - b.y || a.m - b.m).map(c => ({y: c.y, m: c.m, t: c.y + (c.m - 0.5) / 12, v: c.sum / c.n, n: c.n, last: c.last}));
}
// the water-level trend over the last `years` of readings (ending at the latest): Theil-Sen slope in ft/yr (positive = water getting
// deeper) with a Mann-Kendall test; needs 6 monthly values spanning 3 years or more (reaching further back when the window has fewer)
function trendOf(series, years){
  if(!series.length) return null;
  years = years || 10;
  const t1 = series[series.length - 1].t; let pts = series.filter(p => p.t >= t1 - years), ext = false;
  // too few readings in the window (wells measured once a year or less): reach back to the latest 6, up to twice the window
  if(pts.length < 6 && series.length >= 6 && t1 - series[series.length - 6].t <= 2 * years){ pts = series.slice(-6); ext = true; }
  if(pts.length < 6 || t1 - pts[0].t < 3) return null;
  const use = pts;
  const x = use.map(p => p.t), y = use.map(p => p.v), T = NMW.trend(x, y, use.map(p => p.m)), sl = T.slope;
  if(!isFinite(sl)) return null;
  const p = T.p, f = T.f, ic = T.intercept;   // shared Mann-Kendall: tie-corrected, AR(1) correction as described below
  return {slope: sl, p, n: pts.length, from: pts[0].y, to: pts[pts.length - 1].y, t0: pts[0].t, t1, ic, ext, f};
}
// (Now NMW.ar1Factor in nm-water-methods.js, shared by every app; mkVarFactor is kept for reference.)
// How much the Mann-Kendall variance must grow because neighbouring readings are alike. Monthly water levels are strongly
// autocorrelated, and the plain test treats them as independent: simulated wells with no real trend passed p <= 0.1 in 28-77% of
// cases (10% is correct). The readings are detrended (Theil-Sen), each calendar month's own average is taken out (a seasonal cycle is
// not drift) when there are 3 years or more of monthly values, and the lag-1 autocorrelation r gives the factor (1+r)/(1-r), the
// shrink in independent readings for an AR(1) series. It is never below 1; r is held below 0.97 (at 1 the factor has no value). With fewer than 8 readings there is too
// little to estimate r, so the plain test is used. In simulation, flat wells now pass 0-18% (about 10% at moderate autocorrelation); a real decline at the 1 ft/yr watch rate
// is still found about 89% of the time (rates well under 1 ft/yr less often, which does not affect a status).
function mkVarFactor(x, y, sl, mths){
  const n = y.length; if(n < 8) return 1;
  let res = y.map((v, k) => v - sl * x[k]);
  if(mths && n >= 36){ const by = {}; res.forEach((v, k) => { (by[mths[k]] = by[mths[k]] || []).push(v); });
    const mm = {}; for(const m in by) mm[m] = by[m].reduce((a, b) => a + b, 0) / by[m].length;
    res = res.map((v, k) => v - mm[mths[k]]); }
  const mu = res.reduce((a, b) => a + b, 0) / n; let num = 0, den = 0;
  for(let i = 0; i < n; i++){ den += (res[i] - mu) * (res[i] - mu); if(i + 1 < n) num += (res[i] - mu) * (res[i + 1] - mu); }
  if(!(den > 0)) return 1;
  const r = Math.min(0.97, Math.max(0, num / den)); return (1 + r) / (1 - r);
}
function normCdf(z){ const t = 1 / (1 + 0.2316419 * z), d = 0.3989423 * Math.exp(-z * z / 2); return 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); }
const trend10 = series => trendOf(series, 10);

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
// a level from a value and its three limits (any may be blank): `over` = higher is worse
function grade(v, watch, warn, crit, over){
  const hit = lim => lim != null && lim !== '' && isFinite(lim) && (over ? v > +lim : v <= +lim);
  return hit(crit) ? 'critical' : hit(warn) ? 'warning' : hit(watch) ? 'watch' : 'normal';
}
function status(series, trig, bottomFt, now){
  trig = Object.assign({}, TRIG_DEFAULT, trig || {}); now = now || new Date();
  if(!series || !series.length) return {level: 'none'};
  const last = series[series.length - 1], B = baseline(series.slice(0, -1), trig.baseFrom, trig.baseTo), v = B.forMonth(last.m);
  const out = {last, seasonal: B.seasonal, nBase: v.length, parts: []};
  if(v.length >= MIN_BASE) out.rank = v.filter(x => x < last.v).length / v.length * 100;   // context: against the well's history
  // 1. the trend: falling faster than the limits (only a trend the Mann-Kendall test does not put down to noise)
  const tr = trendOf(series, trig.trendYears); out.trend = tr;
  if(tr){ out.trendRate = grade(tr.slope, trig.trWatch, trig.trWarn, trig.trCrit, true); out.trendLevel = tr.p <= TREND_P ? out.trendRate : out.trendRate === 'normal' ? 'normal' : 'notsig'; out.parts.push(out.trendLevel);
    out.thin = tr.n < THIN_N && (out.trendLevel === 'warning' || out.trendLevel === 'critical'); }   // marked, not downgraded
  // 2. how close the water is to the bottom of the well (or the pump intake): the share of that depth still under water
  if(bottomFt != null && isFinite(bottomFt) && bottomFt > 0){
    out.bottom = bottomFt; out.above = bottomFt - last.v; out.leftPct = out.above / bottomFt * 100;
    out.bottomLevel = grade(out.leftPct, trig.btWatch, trig.btWarn, trig.btCrit, false); out.parts.push(out.bottomLevel);
  }
  out.level = out.parts.length ? LEVELS[Math.max(...out.parts.map(p => LEVELS.indexOf(p)))] : 'none';
  out.ageMonths = (now.getFullYear() * 12 + now.getMonth()) - (last.y * 12 + last.m - 1);
  if(out.ageMonths > STALE_MONTHS){ out.stale = true; out.levelThen = out.level; out.level = 'none'; }
  return out;
}
// triggers saved before the rename used other names for the top level; they are read under the new ones
const OLD_TRIG = [['trEmer' + 'g', 'trCrit'], ['btEmer' + 'g', 'btCrit']];
function trigFix(o){ if(!o || typeof o !== 'object') return o; const t = Object.assign({}, o); OLD_TRIG.forEach(([a, b]) => { if(a in t){ if(!(b in t)) t[b] = t[a]; delete t[a]; } }); return t; }
function migrateTriggers(){
  const all = store.get('swsTrig', null); if(all && typeof all === 'object'){ const o = {}; Object.keys(all).forEach(k => { o[k] = trigFix(all[k]); }); store.set('swsTrig', o); }
  const b = store.get('swsTrigBase', null); if(b && typeof b === 'object') store.set('swsTrigBase', trigFix(b));
}
const TRIG_LIMITS = ['trendYears', 'trWatch', 'trWarn', 'trCrit', 'btWatch', 'btWarn', 'btCrit'];
// the starting values for every system: the project's (saved with Your choices), else the ones in the code
const trigBase = () => { const b = store.get('swsTrigBase', null); return Object.assign({}, TRIG_DEFAULT, b && typeof b === 'object' ? b : {}); };
const trigOf = id => Object.assign({}, trigBase(), (store.get('swsTrig', {}))[id] || {});
const trigOwn = id => { const t = (store.get('swsTrig', {}))[id] || {}; return TRIG_LIMITS.filter(k => k in t); };
function setTrigBase(vals){
  const b = {}; TRIG_LIMITS.forEach(k => { if(k in vals) b[k] = vals[k]; }); store.set('swsTrigBase', b);
  S.lvl.clear(); S.lvlGen = (S.lvlGen || 0) + 1; setTimeout(queueLevels);
}
function setTrig(id, patch){ const all = store.get('swsTrig', {}); all[id] = Object.assign({}, all[id] || {}, patch); store.set('swsTrig', all); S.lvl.delete(id); setTimeout(queueLevels); }
function intakeOf(sys, w){ const v = store.get('swsIntake', {})[srcKey(sys, w)]; return v == null ? null : +v; }
function setIntake(sys, w, v){ const all = store.get('swsIntake', {}), k = srcKey(sys, w); if(v === '' || v == null || !isFinite(+v)) delete all[k]; else all[k] = +v; store.set('swsIntake', all); S.lvl.delete(sys.id); setTimeout(queueLevels); }

// ---- one system's page -------------------------------------------------------------------------------------------------------------
function refList(sys){
  const radM = S.f.radius * 1609.344;
  // every well within the distance, nearest first; wells of unknown depth that don't count are offered too (marked), so nothing
  // measured is hidden
  const near = sys._near.concat(sys._nearUnk || []).filter(o => o[1] <= Math.max(radM, 1609.344)).sort((a, b) => a[1] - b[1]);
  return sys.own.map(o => ({i: o[0], d: o[1], own: true, how: o[2]})).concat(near.map(o => ({i: o[0], d: o[1], own: false, sim: o[2]})));
}
// an own well measured since the chosen year, else the best recent nearby well (same unit, then similar depth, then any); an own well
// with no recent reading is used only when nothing recent is near, so the list's Monitoring and Level now columns agree
// A nearby well with only one or two readings can't give a status, so it is the default only when no other well is offered (it is
// still listed and can be charted).
function refDefault(sys){
  const since = S.f.since, rec = r => lastYr(r.i) >= since, all = refList(sys).filter(r => r.sim !== 'unknown-out');
  const pick = L => L.find(r => r.own && rec(r)) || L.find(r => r.sim === 'unit' && rec(r)) || L.find(r => r.sim === 'similar' && rec(r)) || L.find(rec) || L.find(r => r.own) || L[0];
  return (pick(all.filter(r => r.own || S.wl[r.i][6] >= 3)) || pick(all) || {}).i;
}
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
const AVAIL = {P: 'permanent', S: 'seasonal', E: 'NMED: emergency source', I: 'interim', O: 'other', U: 'unknown'};

function select(id, opts){
  if(!S.byId.has(id)) return; opts = opts || {};
  S.sel = id; S.ref = null; S.refExtra = new Set(); store.set('swsSel', id);
  try{ history.replaceState(null, '', viewHash()); }catch(e){}   // a link to this view
  renderList();   // the Systems tab and the Summary now show this system alone
  document.querySelectorAll('#panel-tabs .dtab.sys').forEach(b => { b.classList.remove('dis'); b.removeAttribute('aria-disabled'); });
  renderMapSystems(); renderDetail(); renderPeek();
  SYS_TABS.forEach(k => { $('pane-' + k).scrollTop = 0; });
  if(!opts.stay && (!S.tab || S.tab === 'list' || S.tab === 'summary')) setTab(store.get('swsTab', 'overview'));
}
function destroyCharts(){
  ['lv-canvas', 'pr-canvas', 'cmp-canvas', 'k-canvas', 'dm-canvas', 'pc-canvas'].forEach(id => { const c = Chart.getChart(id); if(c) c.destroy(); });
  if(S.lvChart){ S.lvChart.destroy(); S.lvChart = null; } if(S.pumpChart){ S.pumpChart.destroy(); S.pumpChart = null; }
}
function clearSel(){
  S.sel = null; S.ref = null; S.refExtra = new Set(); S.fitFor = null; store.set('swsSel', null); try{ history.replaceState(null, '', viewHash()); }catch(e){}
  destroyCharts(); S.layers.focus.clearLayers(); S.layers.ref.clearLayers();
  const lg = $('map-legend'); if(lg) lg.classList.remove('has-sel');
  renderNoSel(); renderList(); renderMapSystems(); renderPeek(); setTab('list');
}
function renderNoSel(){
  $('panel-head').innerHTML = '<div class="none"><b>No system selected.</b> Pick one in the list or on the map; its overview, water levels, precipitation and pumping open in the tabs below.</div>';
  SYS_TABS.forEach(k => { $('pane-' + k).innerHTML = '<div class="empty"><b>Choose a system</b> in the Systems tab or on the map.</div>'; });
  document.querySelectorAll('#panel-tabs .dtab.sys').forEach(b => { b.classList.add('dis'); b.setAttribute('aria-disabled', 'true'); });
}
// ---- next steps: what this tool's findings point to, in the four groups of WaterTAP, the Interstate Stream Commission's Water Technical
// Assistance Portal (watertap.mainstreamnm.org), and where to get help. WaterTAP picks systems by the same PWS ID but has no link to one
// system, so the link opens its tool and names the ID to pick. Project names are WaterTAP's own (as shown in the tool, Dec 2026).
const WATERTAP = 'https://watertap.mainstreamnm.org/tool';
function lang(){ return document.documentElement.lang === 'es' ? 'es' : 'en'; }
function tx(en, es){ return lang() === 'es' ? es : en; }   // a sentence in the page's language (Spanish written whole, not word by word)
const HELP_LINKS = [
  ['WaterTAP', WATERTAP, 'the Interstate Stream Commission\'s planning tool: projects, programs and policies with cost and time ranges, funding and technical assistance, and a PDF action plan (no account needed)',
    'la herramienta de planificación de la Comisión Interestatal de Corrientes: proyectos, programas y políticas con rangos de costo y tiempo, financiamiento y asistencia técnica, y un plan de acción en PDF (no requiere cuenta)'],
  ['NMED Drinking Water Bureau: assistance', 'https://www.env.nm.gov/drinking_water/dwb-assistance/', 'technical, managerial and financial help for public water systems',
    'ayuda técnica, administrativa y financiera para sistemas públicos de agua', 'Buró de Agua Potable de NMED: asistencia'],
  ['NMED: water infrastructure projects and funding', 'https://www.env.nm.gov/drinking_water/infrastructure-projects-and-funding/', 'funding programs for drinking water projects',
    'programas de financiamiento para proyectos de agua potable', 'NMED: proyectos y financiamiento de infraestructura de agua'],
  ['New Mexico Rural Water Association', 'https://nmrwa.org/', 'free technical and financial assistance and training for operators and boards, (505) 884-1031',
    'asistencia técnica y financiera gratuita y capacitación para operadores y juntas directivas, (505) 884-1031', 'Asociación de Agua Rural de Nuevo México (NMRWA)'],
  ['NM WARN', 'https://nmrwa.org/nmwarn/', 'the water and wastewater agency response network, utilities helping utilities in emergencies (reached through NMRWA)',
    'la red de respuesta de agencias de agua y aguas residuales: sistemas que se ayudan entre sí en emergencias (por medio de NMRWA)'],
  ['Rural Community Assistance Corporation (RCAC)', 'https://www.rcac.org/', 'technical assistance, training, and guidebooks on funding and small systems',
    'asistencia técnica, capacitación y guías sobre financiamiento y sistemas pequeños'],
  ['Southwest Environmental Finance Center, UNM', 'https://swefc.unm.edu/home/', 'asset management, water loss audits and financial sustainability',
    'gestión de activos, auditorías de pérdidas de agua y sostenibilidad financiera', 'Centro de Finanzas Ambientales del Suroeste, UNM'],
  ['Healy Collaborative Groundwater Monitoring Network', 'https://geoinfo.nmt.edu/resources/water/cgmn/', 'the NM Bureau of Geology measures water levels in wells at no cost to the owner, mutual domestic systems especially',
    'el Buró de Geología de NM mide los niveles de agua en pozos sin costo para el dueño, sobre todo en asociaciones mutuas domésticas', 'Red Colaborativa Healy de Monitoreo de Agua Subterránea'],
];

// ---- System support: RCAC and the NM Rural Water Association ------------------------------------------------------------
// RCAC publishes two things for New Mexico that bear on a small system. Its regionalization layers carry a PWS ID, so those
// match a system exactly. Its project list does not: the system is named only in the project's own text, so those are offered
// as candidates to check, never as a match.
const RCAC_ORG = 'https://services7.arcgis.com/VvDhjy22O6ebUca0/arcgis/rest/services';
const RCAC_REG = RCAC_ORG + '/NM_Regionalization/FeatureServer';
const RCAC_PROJ = RCAC_ORG + '/2025_RCAC_Projects/FeatureServer/2';
const RCAC_LINKS = [
  ['RCAC environmental services', 'https://www.rcac.org/environmental/', 'Servicios ambientales de RCAC', 'technical help to keep a small water, wastewater or solid waste system running: rates, financial records, operations and maintenance plans, emergency response plans',
    'ayuda técnica para mantener funcionando un sistema pequeño de agua, aguas residuales o residuos sólidos: tarifas, registros financieros, planes de operación y mantenimiento, planes de respuesta a emergencias'],
  ['RCAC lending', 'https://www.rcac.org/lending/', 'Préstamos de RCAC', 'loans for environmental infrastructure, including short-term and predevelopment loans that bridge a grant',
    'préstamos para infraestructura ambiental, incluidos préstamos a corto plazo y de predesarrollo que sirven de puente para una subvención'],
  ['RCAC with Native communities', 'https://www.rcac.org/native-communities/', 'RCAC con comunidades nativas', 'drinking water and wastewater help for Tribes and Native communities',
    'ayuda de agua potable y aguas residuales para tribus y comunidades nativas']
];
const NMRWA_LINKS = [
  ['Training calendar', 'https://nmrwa.org/events', 'Calendario de capacitaciones', 'classes for operators and boards, with credit hours', 'clases para operadores y juntas, con horas de crédito'],
  ['Exams and study guides', 'https://nmrwa.org/exams-study-guides/', 'Exámenes y guías de estudio', 'operator certification exams and what to study', 'exámenes de certificación de operadores y qué estudiar'],
  ['Apprenticeship', 'https://nmrwa.org/apprenticeship/', 'Aprendizaje', 'a paid route to a certified operator, which small systems use to replace one who is retiring',
    'una ruta pagada para formar un operador certificado, que los sistemas pequeños usan para reemplazar a uno que se jubila'],
  ['NM WARN', 'https://nmrwa.org/nmwarn/', 'NM WARN', 'utilities helping utilities in an emergency: sign up before you need it, not during',
    'sistemas que se ayudan entre sí en una emergencia: inscríbase antes de necesitarlo, no durante'],
  ['Source water protection', 'https://nmrwa.org/source-water-protection/', 'Protección del agua de origen', 'a plan for protecting what the system draws from', 'un plan para proteger aquello de lo que el sistema extrae'],
  ['Sanitary Projects Act', 'https://nmrwa.org/sanitary-projects-act/', 'Ley de Proyectos Sanitarios', 'the law most New Mexico mutual domestic associations are organised under, and what it requires of a board',
    'la ley bajo la cual se organizan la mayoría de las asociaciones mutuas domésticas de Nuevo México, y lo que exige de una junta'],
  ['Funding programs', 'https://nmrwa.org/funding-programs/', 'Programas de financiamiento', 'the funding NMRWA points systems to', 'el financiamiento al que NMRWA dirige a los sistemas'],
  ['Join NMRWA', 'https://nmrwa.org/join/', 'Afiliarse a NMRWA', 'membership, which is what opens most of the above', 'membresía, que es lo que da acceso a la mayoría de lo anterior']
];
// Each regionalization layer is one effort and carries the PWS ID of the system it is built around, so the index is read once
// per visit and then matched exactly. A system can appear in more than one effort.
let rcacRegIdx = null;
function rcacRegions(){
  if(rcacRegIdx) return rcacRegIdx;
  return (rcacRegIdx = (async () => {
    const meta = await retry1(async () => (await fetchT(RCAC_REG + '?f=json', null, 25000)).json());
    if(meta && meta.error) throw new Error(meta.error.message || 'error');
    const layers = (meta.layers || []);
    const got = await Promise.all(layers.map(async l => {
      try{
        const u = RCAC_REG + '/' + l.id + '/query?' + new URLSearchParams({where: '1=1',
          outFields: 'Water_Syst,PublicSyst,Sys_Type,CITY', returnGeometry: 'false', f: 'json'});
        const j = await (await fetchT(u, null, 25000)).json();
        return (j.results || j.features || []).map(f => ({group: l.name, ...(f.attributes || {})}));
      }catch(e){ return []; }
    }));
    const by = new Map();
    got.flat().forEach(r => {
      const id = String(r.Water_Syst || '').trim().toUpperCase();
      if(!/^NM\d+$/.test(id)) return;
      if(!by.has(id)) by.set(id, []);
      by.get(id).push(r);
    });
    return {by, count: got.flat().length, groups: layers.length};
  })());
}
let rcacProjIdx = null;
function rcacProjects(){
  if(rcacProjIdx) return rcacProjIdx;
  return (rcacProjIdx = (async () => {
    const u = RCAC_PROJ + '/query?' + new URLSearchParams({where: "UPPER(State)='NM'",
      outFields: 'Project_Name,Community_Name,City,State', returnGeometry: 'false', f: 'json'});
    const j = await retry1(async () => (await fetchT(u, null, 25000)).json());
    if(j && j.error) throw new Error(j.error.message || 'error');
    return (j.features || []).map(f => f.attributes || {});
  })());
}
// Words worth matching on: the system's own name without the words every system shares, plus its town.
const RCAC_STOP = new Set(['mdwca', 'mdw', 'mutual', 'domestic', 'water', 'consumers', 'association', 'assoc', 'users', 'system',
  'systems', 'community', 'co', 'inc', 'the', 'of', 'and', 'de', 'la', 'el', 'los', 'las', 'village', 'town', 'city', 'county',
  'district', 'utility', 'utilities', 'authority', 'sewer', 'wastewater', 'ww', 'cdp', 'nm', 'new', 'mexico', 'regional', 'assn']);
function rcacTerms(sys){
  const words = String(sys.name || '').toLowerCase().replace(/[^a-z0-9ñáéíóú ]+/g, ' ').split(/\s+/)
    .filter(w => w.length > 3 && !RCAC_STOP.has(w));
  const city = String(sys.city || '').toLowerCase().replace(/[^a-z0-9ñáéíóú ]+/g, ' ').trim();
  return {words: [...new Set(words)], city: city && city.length > 3 && !RCAC_STOP.has(city) ? city : ''};
}
function rcacCandidates(sys, rows){
  const {words, city} = rcacTerms(sys);
  if(!words.length && !city) return [];
  return rows.map(r => {
    const hay = [r.Project_Name, r.Community_Name, r.City].filter(Boolean).join(' · ').toLowerCase();
    const hitName = words.filter(w => hay.includes(w));
    const hitCity = city && hay.includes(city);
    if(!hitName.length && !hitCity) return null;
    return {r, why: hitName.length ? tx('name', 'nombre') : tx('town', 'pueblo'), strong: hitName.length > 0};
  }).filter(Boolean).sort((a, b) => (b.strong ? 1 : 0) - (a.strong ? 1 : 0)).slice(0, 8);
}

const WT_GROUPS = ['Environmental Management', 'Infrastructure', 'Capacity Building and Planning', 'Water Rights'];
// WaterTAP's own Spanish names for its groups and tasks (watertap.mainstreamnm.org/tool?lang=es)
const WT_ES = {'Environmental Management': 'Gestión Ambiental', 'Infrastructure': 'Infraestructura', 'Capacity Building and Planning': 'Desarrollo de Capacidades y Planificación', 'Water Rights': 'Derechos de Agua',
  'Resource Monitoring for Water Availability and Water Quality': 'Monitoreo de Recursos para la Disponibilidad y Calidad del Agua', 'Conservation Planning': 'Planificación de la Conservación',
  'Growth Plan': 'Plan de Crecimiento', 'Education and Outreach': 'Educación y Divulgación', 'Physical System Maintenance': 'Mantenimiento del Sistema Físico',
  'Train Staff and Volunteers': 'Capacitar Personal y Voluntarios', 'Add Emergency Water Source': 'Agregar una Fuente de Agua de Emergencia', 'Transfer Water Rights': 'Transferir Derechos de Agua'};
function wtName(n){ return lang() === 'es' && WT_ES[n] ? WT_ES[n] : n; }
const LEVEL_WORD_ES = {normal: 'normal', notsig: 'no significativo', watch: 'vigilancia', warning: 'advertencia', critical: 'crítico', old: 'antiguo', nostatus: 'sin estado'};
const DM_NAMES_ES = ['anormalmente seco', 'sequía moderada', 'sequía severa', 'sequía extrema', 'sequía excepcional'];
function lvWord(lv){ return (lang() === 'es' ? LEVEL_WORD_ES : LEVEL_WORD)[lv] || lv; }
function dmName(i){ return (lang() === 'es' ? DM_NAMES_ES : DM_NAMES)[i]; }
// days of storage: NMED's storage over the average day of the latest metered year (as WaterTAP's "days of water storage")
function storageDays(sys){
  if(!sys.store_gal || !(sys._pumpAf > 0)) return null;
  const perDay = sys._pumpAf * 325851 / 365, d = sys.store_gal / perDay;
  return {d, partial: !fullyMetered(sys), year: sys._pumpLast};
}
function sdTxt(sd){ const v = sd.d < 1 ? fmt(sd.d * 24) + tx(' hours', ' horas') : fmt(sd.d, sd.d < 10 ? 1 : 0) + tx(' days', ' días'); return (sd.partial ? tx('at most about ', 'como máximo unos ') : tx('about ', 'unos ')) + v; }
function stateGpcdQ(){   // the statewide upper quartile of gallons per person per day, metered community systems in scope, unlikely values left out of the line only
  if(S._gq != null) return S._gq;
  const v = S.sys.filter(x => x.type === 'C' && x.pop <= SCOPE_POP && fullyMetered(x) && x._gpcd > 0 && x._gpcd >= PUMP_CHECK.lowGpcd && x._gpcd <= PUMP_CHECK.highGpcd).map(x => x._gpcd);
  return (S._gq = v.length >= 20 ? {q3: quant(v, .75), med: quant(v, .5), n: v.length} : null);
}
function nextSteps(sys){
  const L = S.lvl.get(sys.id), lv = L && L.level !== 'pending' ? (L.level === 'error' ? 'nostatus' : L.level) : null;
  const wt = name => `<i>${esc(wtName(name))}</i>`, out = {}; WT_GROUPS.forEach(g => { out[g] = []; });
  const RM = wt('Resource Monitoring for Water Availability and Water Quality'), well = esc(L && L.i != null ? WL(L.i).name : tx('the well', 'el pozo'));
  const healyA = `<a href="https://geoinfo.nmt.edu/resources/water/cgmn/" target="_blank" rel="noopener">${tx('Healy Collaborative Groundwater Monitoring Network', 'Red Colaborativa Healy de Monitoreo de Agua Subterránea')}</a>`;
  const healy = tx(`the NM Bureau of Geology's ${healyA} measures wells at no cost to the owner`, `la ${healyA} del Buró de Geología de NM mide pozos sin costo para el dueño`);
  // environmental management: monitoring
  if(sys._mon === 'own' && lv && lv !== 'old' && lv !== 'nostatus')
    out['Environmental Management'].push(tx(`Water levels are measured in a supply well${L.last ? ' (latest reading ' + esc(L.last) + ')' : ''}, and this tool sets Watch, Warning and Critical thresholds for it: the monitoring and action thresholds WaterTAP's ${RM} asks for. Keep measuring, at least yearly, in the same season.`,
      `Se mide el nivel del agua en un pozo de suministro${L.last ? ' (última lectura ' + esc(L.last) + ')' : ''}, y esta herramienta le fija umbrales de Vigilancia, Advertencia y Crítico: los umbrales de monitoreo y de acción que pide ${RM} en WaterTAP. Siga midiendo, al menos una vez al año, en la misma temporada.`));
  else if(sys._mon === 'own')
    out['Environmental Management'].push(tx(`A supply well has water-level readings, but ${lv === 'old' ? 'the latest is ' + esc(L.last || 'old') + ': measuring has lapsed' : 'too few for a status'}. Resume measuring (WaterTAP: ${RM}); ${healy}.`,
      `Un pozo de suministro tiene lecturas del nivel del agua, pero ${lv === 'old' ? 'la última es de ' + esc(L.last || 'hace tiempo') + ': se dejó de medir' : 'son muy pocas para dar un estado'}. Vuelva a medir (WaterTAP: ${RM}); ${healy}.`));
  else
    out['Environmental Management'].push(tx(`No supply well has water-level readings${sys._mon === 'near' ? '; the status here comes from a well ' + dist(sys._nearest[1]) + ' away' : ''}. Start measuring one (WaterTAP: ${RM}); ${healy}.`,
      `Ningún pozo de suministro tiene lecturas del nivel del agua${sys._mon === 'near' ? '; el estado aquí viene de un pozo a ' + dist(sys._nearest[1]) : ''}. Empiece a medir uno (WaterTAP: ${RM}); ${healy}.`));
  // infrastructure: supply at risk, no backup, storage
  const EWS = wt('Add Emergency Water Source');
  if(lv === 'critical' || lv === 'warning'){ const w0 = lvWord(lv); out['Infrastructure'].push(tx(`<b>${w0[0].toUpperCase() + w0.slice(1)}</b> water level in ${well} (see Water levels). Plan a backup before it is needed: WaterTAP's ${EWS} (agreements with a neighboring provider, or a pipe connection), and a deeper or new well if the level keeps falling.`,
      `Nivel del agua en <b>${w0}</b> en ${well} (vea Niveles de agua). Planee un respaldo antes de necesitarlo: ${EWS} en WaterTAP (acuerdos con un proveedor vecino, o una conexión por tubería), y un pozo más profundo o nuevo si el nivel sigue bajando.`)); }
  else if(lv === 'watch')
    out['Infrastructure'].push(tx(`<b>Watch</b> water level in ${well}: no action yet; check it again at the next reading.`, `Nivel del agua en <b>vigilancia</b> en ${well}: no hace falta actuar todavía; revíselo en la próxima lectura.`));
  if(sys.wells.length === 1) out['Infrastructure'].push(tx(`One source on record (NMED): a failure or a falling water level leaves no backup. WaterTAP: ${EWS}.`, `Una sola fuente registrada (NMED): una falla o un nivel del agua en descenso deja al sistema sin respaldo. WaterTAP: ${EWS}.`));
  const sd = storageDays(sys);
  if(sd) out['Infrastructure'].push(tx(`Storage holds <b>${sdTxt(sd)}</b> of average use (NMED's ${fmt(sys.store_gal)} gallons over the average metered day of ${sd.year}${sd.partial ? `; only ${sys._nWellPump} of ${sys.wells.length} supply wells are metered, so real use is higher and the days fewer` : ''}). WaterTAP shows days of storage too.`,
      `El almacenamiento alcanza para <b>${sdTxt(sd)}</b> de uso promedio (los ${fmt(sys.store_gal)} galones de NMED entre el día promedio medido de ${sd.year}${sd.partial ? `; solo ${sys._nWellPump} de ${sys.wells.length} pozos de suministro tienen medidor, así que el uso real es mayor y los días son menos` : ''}). WaterTAP también muestra los días de almacenamiento.`));
  else if(sys.store_gal) out['Infrastructure'].push(tx(`Storage: ${fmt(sys.store_gal)} gallons (NMED); with no metered pumping, the days it lasts can't be worked out here.`, `Almacenamiento: ${fmt(sys.store_gal)} galones (NMED); sin bombeo medido, aquí no se puede calcular cuántos días dura.`));
  // capacity building and planning: use
  const q = stateGpcdQ(), CP = wt('Conservation Planning');
  if(sys._pumpChg != null && sys._pumpChg >= 10) out['Capacity Building and Planning'].push(tx(`Pumping is up ${fmt(sys._pumpChg)}% (latest years against the ones before). WaterTAP: ${CP}, and ${wt('Growth Plan')} if the community is growing.`,
      `El bombeo subió ${fmt(sys._pumpChg)}% (los años más recientes contra los anteriores). WaterTAP: ${CP}, y ${wt('Growth Plan')} si la comunidad está creciendo.`));
  if(sys._gpcd > 0 && q && sys._gpcd >= q.q3) out['Capacity Building and Planning'].push(tx(`${fmt(sys._gpcd)} gallons per person per day${sys._gpcd > PUMP_CHECK.highGpcd ? ' (unlikely: check the meter and the population first)' : ''}, in the top quarter of metered small systems statewide (median ${fmt(q.med)}). WaterTAP: ${CP}; ${wt('Physical System Maintenance')} if leaks are a cause.`,
      `${fmt(sys._gpcd)} galones por persona por día${sys._gpcd > PUMP_CHECK.highGpcd ? ' (poco probable: revise primero el medidor y la población)' : ''}, en el cuarto más alto de los sistemas pequeños con medidor del estado (mediana ${fmt(q.med)}). WaterTAP: ${CP}; ${wt('Physical System Maintenance')} si hay fugas.`));
  if(sys._pumpAf == null) out['Capacity Building and Planning'].push(tx(`No metered pumping on record, so use can't be compared with the state here. Knowing how much is pumped underpins WaterTAP's ${CP}.`, `No hay bombeo medido registrado, así que aquí no se puede comparar el uso con el del estado. Saber cuánto se bombea es la base de ${CP} en WaterTAP.`));
  if(sys._dm != null && sys._dm >= 2) out['Capacity Building and Planning'].push(tx(`This week's Drought Monitor: D${sys._dm} ${dmName(sys._dm)}. WaterTAP: ${wt('Education and Outreach')} (conservation messages to customers) and ${CP}.`,
      `Monitor de Sequía de esta semana: D${sys._dm} ${dmName(sys._dm)}. WaterTAP: ${wt('Education and Outreach')} (mensajes de conservación para los usuarios) y ${CP}.`));
  // water rights: OSE's water-right records on the matched OSE records, against metered pumping
  const R = rightsOf(sys), TWR = wt('Transfer Water Rights');
  if(R.n){ const pct = sys._pumpAf != null ? sys._pumpAf / R.af * 100 : null, part = R.wellsWith < sys.wells.length;
    out['Water Rights'].push(tx(`OSE lists <b>${fmt(R.af, R.af < 10 ? 2 : 1)} AF a year</b> of water rights on ${R.wellsWith} of ${sys.wells.length} supply wells (Pumping tab)${pct == null ? '; with no metered pumping, use can\'t be compared with them here' : `; ${sys._pumpLast} pumping was <b>${fmt(pct)}%</b> of that${pct > 100 ? ' — more than the rights allow: check the records with OSE' : ''}`}${part ? '. Supply wells without a matched OSE record may hold more rights' : ''}. WaterTAP: ${TWR} if more water is needed.`,
      `La OSE lista <b>${fmt(R.af, R.af < 10 ? 2 : 1)} acre-pies al año</b> de derechos de agua en ${R.wellsWith} de ${sys.wells.length} pozos (pestaña Bombeo)${pct == null ? '; sin bombeo medido, aquí no se puede comparar el uso con ellos' : `; el bombeo de ${sys._pumpLast} fue <b>${fmt(pct)}%</b> de eso${pct > 100 ? ' — más de lo que permiten los derechos: revise los registros con la OSE' : ''}`}${part ? '. Los pozos sin registro de la OSE enlazado pueden tener más derechos' : ''}. WaterTAP: ${TWR} si se necesita más agua.`)); }
  else out['Water Rights'].push(tx(`${sys._nOse ? 'No water right is listed on the matched OSE records' : 'No supply well has a matched OSE record, so its water rights can\'t be looked up'}. WaterTAP covers water-rights projects, such as ${TWR}.`,
    `${sys._nOse ? 'No hay derechos de agua en los registros de la OSE enlazados' : 'Ningún pozo tiene un registro de la OSE enlazado, así que no se pueden buscar sus derechos de agua'}. WaterTAP cubre proyectos de derechos de agua, como ${TWR}.`));
  // wildfire at a source
  if(sys.fires || sys.hpcc){ const f = (sys.fires || [])[0];
    out['Environmental Management'].push(tx(`${f ? `A source sits inside the ${esc(f[0] || 'unnamed')} fire perimeter (${f[1]})` : 'One of the Hermits Peak-Calf Canyon fire water systems'}: burned ground sends sediment, ash and debris into springs, intakes and shallow wells for years. Watch turbidity and quality after storms (Overview, Background).`,
      `${f ? `Una fuente está dentro del perímetro del incendio ${esc(f[0] || 'sin nombre')} (${f[1]})` : 'Uno de los sistemas de agua del incendio Hermits Peak-Calf Canyon'}: el suelo quemado arrastra sedimentos, ceniza y escombros a manantiales, tomas y pozos someros durante años. Vigile la turbidez y la calidad después de las tormentas (Panorama, Contexto).`)); }
  return {out, lv};
}
function helpListHtml(sys){
  return `<ul class="help-list">${HELP_LINKS.map(([t, u, d, des, tes]) => `<li><a href="${u}${u === WATERTAP && lang() === 'es' ? '?lang=es' : ''}" target="_blank" rel="noopener">${esc(tx(t, tes || t))}</a>: ${esc(tx(d, des || d))}${u === WATERTAP ? tx(` (pick <b>${esc(sys.id)}</b> in its list)`, ` (elija <b>${esc(sys.id)}</b> en su lista)`) : ''}</li>`).join('')}</ul>`;
}
// notes and priorities for one system, kept in this browser (like WaterTAP's notes); printed on the Board summary
function sysNotes(id){ return (store.get('sws-notes', {})[id]) || ''; }
function setSysNotes(id, t){ const all = store.get('sws-notes', {}); if(t.trim()) all[id] = t; else delete all[id]; store.set('sws-notes', all); }
function nextStepsHtml(sys){
  const {out, lv} = nextSteps(sys), urgent = lv === 'critical' || lv === 'warning', wtl = `${WATERTAP}${lang() === 'es' ? '?lang=es' : ''}`;
  return `${urgent ? `<p class="ns-urgent">${tx(`<b>${lv === 'critical' ? 'Critical' : 'Warning'} water level.</b> Where to get help is listed below; NM WARN is for emergencies.`, `<b>Nivel del agua ${lv === 'critical' ? 'crítico' : 'en advertencia'}.</b> Abajo está dónde pedir ayuda; NM WARN es para emergencias.`)}</p>` : ''}
    <p class="hint">${tx(`What this tool's findings point to, in the four groups of <a href="${wtl}" target="_blank" rel="noopener">WaterTAP</a>, the Interstate Stream Commission's planning tool (project names in <i>italics</i> are WaterTAP's). Screening, not a plan: the system knows its own needs.${lv ? '' : ' The water-level status is still loading.'}`,
      `Lo que indican los resultados de esta herramienta, en los cuatro grupos de <a href="${wtl}" target="_blank" rel="noopener">WaterTAP</a>, la herramienta de planificación de la Comisión Interestatal de Corrientes (los nombres de proyectos en <i>cursiva</i> son de WaterTAP). Es una revisión preliminar, no un plan: el sistema conoce sus propias necesidades.${lv ? '' : ' El estado del nivel del agua todavía se está cargando.'}`)}</p>
    <div class="ns-groups">${WT_GROUPS.map(g => `<div class="ns-g"><h4>${esc(wtName(g))}</h4><ul>${(out[g].length ? out[g] : [tx('Nothing flagged by this tool.', 'Esta herramienta no señala nada.')]).map(x => `<li>${x}</li>`).join('')}</ul></div>`).join('')}</div>
    <h4 class="ns-help">${tx('Where to get help', 'Dónde pedir ayuda')}</h4>${helpListHtml(sys)}
    <p class="noprint"><a class="btn small primary" href="${wtl}" target="_blank" rel="noopener">${tx('Open WaterTAP ↗', 'Abrir WaterTAP ↗')}</a> <span class="hint">${tx(`and pick <b>${esc(sys.id)}</b> (${esc(sys.name)}) in its list.`, `y elija <b>${esc(sys.id)}</b> (${esc(sys.name)}) en su lista.`)}</span></p>`;
}
// RCAC's own two New Mexico layers, read live: an exact PWS-ID match for regionalization, and projects offered as candidates.
async function renderRcac(sys){
  const box = $('rcac-box'); if(!box) return;
  const parts = [];
  try{
    const idx = await rcacRegions(), hit = idx.by.get(String(sys.id).toUpperCase()) || [];
    // NMED is the authority on what a PWS ID is called: it issues the ID and the name together. RCAC carries its own name for
    // the system, and where that shares no real word with NMED's, NMED's name is the one this tool shows and RCAC's is reported
    // as RCAC's label for the effort, not as this system's name. At least one RCAC record does disagree (NM3504021).
    const nmedWords = new Set(String(sys.name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3 && !RCAC_STOP.has(w)));
    const odd = hit.filter(h => { const w = String(h.PublicSyst || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
      .filter(x => x.length > 3 && !RCAC_STOP.has(x)); return w.length && !w.some(x => nmedWords.has(x)); });
    if(hit.length){
      parts.push(`<div class="find">${tx(`RCAC lists this system in <b>${hit.map(h => esc(h.group)).join('</b>, <b>')}</b>, ${hit.length === 1 ? 'a regionalization effort' : 'regionalization efforts'} it maps in New Mexico. Regionalization is systems joining up to share an operator, a source, billing or a board.`,
        `RCAC incluye este sistema en <b>${hit.map(h => esc(h.group)).join('</b>, <b>')}</b>, ${hit.length === 1 ? 'un esfuerzo de regionalización' : 'esfuerzos de regionalización'} que mapea en Nuevo México. La regionalización es que varios sistemas se unan para compartir un operador, una fuente, la facturación o una junta.`)}</div>`);
      odd.forEach(h => parts.push(`<p class="hint">${tx(`RCAC labels that effort's system <b>${esc(h.PublicSyst)}</b>. NMED, which issues the ID, records ${esc(sys.id)} as <b>${esc(sys.name)}</b>, and that is the name used throughout this tool. Treat RCAC's as its own label for the effort, and check the ID before relying on the link.`,
        `RCAC etiqueta al sistema de ese esfuerzo como <b>${esc(h.PublicSyst)}</b>. NMED, que emite el ID, registra ${esc(sys.id)} como <b>${esc(sys.name)}</b>, y ese es el nombre que se usa en toda esta herramienta. Trate el de RCAC como su propia etiqueta del esfuerzo, y verifique el ID antes de confiar en el vínculo.`)}</p>`));
    } else {
      parts.push(`<p class="hint">${tx(`This system is not in RCAC's New Mexico regionalization layers (${idx.groups} efforts mapped). That means only that RCAC has not mapped it, not that joining up is off the table.`,
        `Este sistema no está en las capas de regionalización de Nuevo México de RCAC (${idx.groups} esfuerzos mapeados). Eso solo significa que RCAC no lo ha mapeado, no que unirse quede descartado.`)}</p>`);
    }
  }catch(e){ parts.push(`<p class="hint">${tx('RCAC\'s regionalization layers did not answer.', 'Las capas de regionalización de RCAC no respondieron.')}</p>`); }
  try{
    const rows = await rcacProjects(), cand = rcacCandidates(sys, rows);
    if(cand.length){
      parts.push(`<h4 class="ns-help">${tx('RCAC projects that may be this system', 'Proyectos de RCAC que podrían ser este sistema')}</h4>` +
        `<p class="hint">${tx('RCAC\'s project list carries no PWS ID, so these are matched on the words in the project and the town, not on an ID. Check before relying on one.', 'La lista de proyectos de RCAC no lleva un ID de PWS, así que estos se emparejan por las palabras del proyecto y el pueblo, no por un ID. Verifique antes de confiar en alguno.')}</p>` +
        `<ul class="help-list">${cand.map(c => `<li>${esc(c.r.Project_Name || tx('Project', 'Proyecto'))}${c.r.Community_Name ? ' <small>· ' + esc(c.r.Community_Name) + '</small>' : ''} <small>(${tx('matched on', 'emparejado por')} ${esc(c.why)})</small></li>`).join('')}</ul>`);
    }
    parts.push(`<p class="hint">${tx(`RCAC records <b>${rows.length}</b> environmental projects in New Mexico in its 2025 layer — rate studies, financial records, operations and emergency response plans, wastewater audits — which is the kind of help it gives a system this size.`,
      `RCAC registra <b>${rows.length}</b> proyectos ambientales en Nuevo México en su capa de 2025 — estudios de tarifas, registros financieros, planes de operación y de respuesta a emergencias, auditorías de aguas residuales — que es el tipo de ayuda que da a un sistema de este tamaño.`)}</p>`);
  }catch(e){ parts.push(`<p class="hint">${tx('RCAC\'s project layer did not answer.', 'La capa de proyectos de RCAC no respondió.')}</p>`); }
  box.innerHTML = parts.join('');
}
function renderNextSteps(){
  const el = $('next-steps'), sys = S.sel && S.byId.get(S.sel); if(!el || !sys) return;
  el.innerHTML = nextStepsHtml(sys);
  if(!S.lvl.get(sys.id)){ const id = sys.id, gen = S.lvlGen; S.lvl.set(id, {level: 'pending'});
    levelNow(sys).then(r => { if(gen === S.lvlGen){ S.lvl.set(id, r); updateLvlCells(); } }, e => { if(gen === S.lvlGen){ S.lvl.set(id, {level: 'error', err: String(e.message || e)}); updateLvlCells(); } }); }
}
// ---- the board summary: one printed page for a board or council (the system, its three statuses, the water-level chart, next steps,
// where to get help, and room for notes)
function boardSheetHtml(sys){
  const L = S.lvl.get(sys.id), lv = L && L.level !== 'pending' ? L.level : null, w = L && L.i != null ? WL(L.i) : null;
  const sd = storageDays(sys), dmTxt = sys._dm == null ? tx('not loaded', 'no cargado') : sys._dm < 0 ? tx('none this week', 'ninguna esta semana') : 'D' + sys._dm + ' ' + dmName(sys._dm);
  const usdmA = USDM ? (USDM.c[sys.huc10] ? sys.huc10 : USDM.c[sys.fips] ? sys.fips : null) : null, un = usdmA ? usdmNow(usdmA) : null;
  const cv = $('lv-canvas'), ch = cv && Chart.getChart(cv); let img = '';
  if(ch){ try{ img = `<img class="b-chart" alt="${tx('Water levels chart', 'Gráfica de niveles de agua')}" src="${ch.toBase64Image('image/png', 1)}">`; }catch(e){} }
  const {out} = nextSteps(sys);
  const box = (t, v, d) => `<div class="b-box"><div class="b-t">${t}</div><div class="b-v">${v}</div><div class="b-d">${d}</div></div>`;
  return `<h1>${esc(sys.name)}</h1>
    <div class="b-sub">${esc(sys.id)} · ${esc([sys.city, tx(sys.county + ' County', 'Condado de ' + sys.county)].filter(Boolean).join(', '))} · ${fmt(sys.pop)} ${tx('people', 'personas')} · ${sys.wells.length} ${tx('supply well' + (sys.wells.length === 1 ? '' : 's'), sys.wells.length === 1 ? 'pozo de suministro' : 'pozos de suministro')} · ${tx('prepared', 'preparado el')} ${new Date().toISOString().slice(0, 10)}</div>
    <div class="b-boxes">
      ${box(tx('Water level', 'Nivel del agua'), lv ? `<span class="lv ${lv}">${lvWord(lv)}</span>` : '–', w ? `${esc(w.name)} · ${tx('latest reading', 'última lectura')} ${esc(L.last || w.last)}${(() => { const T = S.status && S.ref === L.i ? S.status.trend : null; if(!T) return ''; const r = NMW.risingRate(T.slope); return ` · ${tx('trend', 'tendencia')} ${T.from}–${T.to}: ${r > 0 ? '+' : ''}${fmt(r, 2)} ${tx('ft/yr (+ = rising)', 'pies/año (+ = subiendo)')}${T.p > TREND_P ? tx(', not significant', ', no significativa') : ''}`; })()}` : tx('no well with water-level readings', 'ningún pozo con lecturas del nivel del agua'))}
      ${box(tx('Drought', 'Sequía'), esc(dmTxt), `${tx('U.S. Drought Monitor', 'Monitor de Sequía de EE. UU.')}${droughtDate() ? tx(', map of ', ', mapa del ') + droughtDate() : ''}${un ? ` · ${esc(USDM.names[usdmA])}: ${fmt(un.pct[1], 0)}% ${tx('in D1 or worse, week of', 'en D1 o peor, semana del')} ${un.date}` : ''}`)}
      ${box(tx('Pumping', 'Bombeo'), sys._pumpAf == null ? '–' : fmt(sys._pumpAf, 1) + tx(' AF', ' acre-pies'), sys._pumpAf == null ? tx('no metered pumping found', 'no se encontró bombeo medido') : `${sys._pumpLast}${fullyMetered(sys) ? '' : tx(` (${sys._nWellPump} of ${sys.wells.length} wells metered${sys._nPump > sys._nWellPump ? `, ${sys._nPump} meters in all` : ''})`, ` (${sys._nWellPump} de ${sys.wells.length} pozos con medidor${sys._nPump > sys._nWellPump ? `, ${sys._nPump} medidores en total` : ''})`)}${sys._gpcd ? ' · ' + fmt(sys._gpcd) + tx(' gal/person/day', ' gal/persona/día') : ''}${sys._pumpChg != null ? ' · ' + (sys._pumpChg > 0 ? '+' : '') + fmt(sys._pumpChg) + tx('% vs earlier years', '% frente a años anteriores') : ''}${sd ? tx(' · storage ', ' · almacenamiento: ') + sdTxt(sd) + tx(' of use', ' de uso') : ''}`)}
    </div>
    ${img || `<p class="b-note">${tx('Open the Water levels tab before printing to include the chart.', 'Abra la pestaña Niveles de agua antes de imprimir para incluir la gráfica.')}</p>`}
    <h2>${tx("Next steps (WaterTAP's four groups)", 'Próximos pasos (los cuatro grupos de WaterTAP)')}</h2>
    <div class="b-next">${WT_GROUPS.map(g => `<div><b>${esc(wtName(g))}:</b> ${(out[g].length ? out[g] : [tx('Nothing flagged by this tool.', 'Esta herramienta no señala nada.')]).map(x => x.replace(/<a [^>]*>|<\/a>/g, '')).join(' ')}</div>`).join('')}</div>
    <h2>${tx('Where to get help', 'Dónde pedir ayuda')}</h2>
    <div class="b-help">${HELP_LINKS.map(([t, u, d, des, tes]) => `<span><b>${esc(tx(t, tes || t))}</b> ${esc(u.replace(/^https:\/\//, '').replace(/\/$/, ''))}${u === WATERTAP ? tx(' (pick ', ' (elija ') + esc(sys.id) + ')' : ''}</span>`).join(' · ')}</div>
    <h2>${tx('Notes and decisions', 'Notas y decisiones')}</h2>${sysNotes(sys.id) ? `<div class="b-notes">${esc(sysNotes(sys.id))}</div>` : ''}<div class="b-lines"><i></i><i></i>${sysNotes(sys.id) ? '' : '<i></i><i></i>'}</div>
    <div class="b-foot">${tx('NM Small Water Systems Drought Tool', 'Herramienta de Sequía para Sistemas de Agua Pequeños de NM')} · ${esc(location.origin + location.pathname)} · ${tx('Sources: NMED Drinking Water Bureau; NM OSE well records and meter reports; NM Unified Water Data API water levels; U.S. Drought Monitor. Triggers are screening values for planning, not regulatory limits.', 'Fuentes: Buró de Agua Potable de NMED; registros de pozos y reportes de medidores de la OSE de NM; niveles de agua de la API Unificada de Datos de Agua de NM; Monitor de Sequía de EE. UU. Los umbrales son valores de revisión para planificar, no límites reglamentarios.')}</div>`;
}
function printBoard(){
  const sys = S.sel && S.byId.get(S.sel); if(!sys) return;
  beforePrint(); let el = $('board-sheet'); if(!el){ el = document.createElement('div'); el.id = 'board-sheet'; document.body.appendChild(el); }
  setTimeout(() => { el.innerHTML = boardSheetHtml(sys); document.body.classList.add('board-print');
    const done = () => { document.body.classList.remove('board-print'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 60); }, 80);
}
// ---- datasets from the Public Water Data Catalog (tools/catalog_context.py) ----
const FAC = {WL: 'well', SP: 'spring', IN: 'intake', IG: 'infiltration gallery', CC: 'consecutive connection', RS: 'reservoir', CW: 'clear well', CH: 'common header',
  CS: 'cistern', OT: 'other', TP: 'treatment plant', PC: 'pressure control', SS: 'sampling station', NP: 'non-piped'};
const FAC_ES = {WL: 'pozo', SP: 'manantial', IN: 'toma', IG: 'galería de infiltración', CC: 'conexión consecutiva', RS: 'embalse', CW: 'tanque de agua clara', CH: 'cabezal común',
  CS: 'cisterna', OT: 'otro', TP: 'planta de tratamiento', PC: 'control de presión', SS: 'punto de muestreo', NP: 'sin tubería'};
const WPR_NAMES = {1: 'Northeast New Mexico', 2: 'San Juan Basin', 3: 'Jemez y Sangre', 4: 'Southwest New Mexico', 5: 'Tularosa-Sacramento-Salt Basins', 6: 'Northwest New Mexico',
  7: 'Taos', 8: 'Mora-San Miguel-Guadalupe', 9: 'Colfax', 10: 'Lower Pecos Valley', 11: 'Lower Rio Grande', 12: 'Middle Rio Grande', 13: 'Estancia Basin', 14: 'Rio Chama',
  15: 'Socorro-Sierra', 16: 'Lea County'};
const WR_STATUS = {PMT: 'permit', LIC: 'license', DCL: 'declaration', ADJ: 'adjudicated', APP: 'application', CAN: 'cancelled', DEN: 'denied', WTD: 'withdrawn'};   // other codes are shown as OSE gives them
const WR_OK = new Set((D.catalog && D.catalog.valid_wr) || ['PMT', 'LIC', 'DCL', 'ADJ']);
const facTxt = c => lang() === 'es' ? (FAC_ES[c] || c) : (FAC[c] || c);
const nmwrrs = f => { const a = String(f).split('-');   // OSE file BASIN-NUMBER-SUFFIX (the suffix may hold dashes)
  return `https://nmwrrs.ose.nm.gov/ReportDispatcher?type=WRHTML&name=WaterRightSummaryHTML.jrxml&basin=${encodeURIComponent(a[0])}&nbr=${encodeURIComponent(a[1] || '')}&suffix=${encodeURIComponent(a.slice(2).join('-'))}`; };
const dwwUrl = sys => `https://dww.water.net.env.nm.gov/NMDWW/JSP/WaterSystemDetail.jsp?tinwsys_is_number=${sys.dww}&tinwsys_st_code=NM&wsnumber=${encodeURIComponent(sys.id)}&DWWState=NM`;
const ext = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
// the water rights on the OSE records the page uses now (a record you accept brings its own), each right once
function rightsOf(sys){
  const by = new Map();
  sys.wells.forEach(w => { const o = w._ose; if(!o || !o.wr) return;
    o.wr.forEach(k => { const r = (D.wr || {})[k]; if(!r) return; const x = by.get(k) || {k, file: r[0], status: r[1], use: r[2], af: r[3], wells: []}; x.wells.push(w.name || w.fid); by.set(k, x); }); });
  const list = [...by.values()].sort((a, b) => (WR_OK.has(b.status) - WR_OK.has(a.status)) || ((b.af || 0) - (a.af || 0)) || a.file.localeCompare(b.file));
  const ok = list.filter(r => WR_OK.has(r.status) && r.af > 0);
  return {list, af: ok.reduce((a, r) => a + r.af, 0), n: ok.length, wellsWith: sys.wells.filter(w => w._ose && w._ose.wr && w._ose.wr.length).length};
}
function waterRightsHtml(sys){
  const R = rightsOf(sys), nO = sys._nOse;
  if(!R.list.length) return `<div class="card" id="card-wr"><h3>${tx('Water rights (OSE)', 'Derechos de agua (OSE)')}</h3><p class="hint" style="margin:0">${nO ? tx('No water right is listed on the matched OSE records in OSE\'s water-right records.', 'Los registros de la OSE no listan ningún derecho de agua en los registros de pozo enlazados.') : tx('No supply well has a matched OSE record, so its water rights can\'t be looked up. Accepting the right record in the Overview tab adds them.', 'Ningún pozo tiene un registro de la OSE enlazado, así que no se pueden buscar sus derechos de agua. Aceptar el registro correcto en la pestaña Panorama los agrega.')}</p></div>`;
  const pct = sys._pumpAf != null && R.af > 0 ? sys._pumpAf / R.af * 100 : null;
  const rows = R.list.map(r => `<tr${WR_OK.has(r.status) && r.af > 0 ? '' : ' class="dim"'}><td><a class="m" href="${esc(nmwrrs(r.file))}" target="_blank" rel="noopener" title="${tx('OSE water right summary (NMWRRS)', 'Resumen del derecho de agua de la OSE (NMWRRS)')}">${esc(r.file)}</a></td>
    <td>${esc(r.status)}${WR_STATUS[r.status] ? ' <small>' + esc(WR_STATUS[r.status]) + '</small>' : ''}</td><td>${esc(r.use)}</td><td class="m">${r.af == null ? '–' : fmt(r.af, r.af < 10 ? 2 : 1)}</td><td><small>${esc(r.wells.join(', '))}</small></td></tr>`).join('');
  return `<div class="card" id="card-wr"><h3>${tx('Water rights (OSE)', 'Derechos de agua (OSE)')}</h3>
    <div class="facts" style="margin-top:0">
      <div class="fact"><div class="v">${R.n ? fmt(R.af, R.af < 10 ? 2 : 1) + ' AF' : '–'}</div><div class="l">${tx(`permitted diversion a year: ${R.n} water right${R.n === 1 ? '' : 's'} (permit, license, declaration or adjudicated) on ${R.wellsWith} of ${sys.wells.length} supply wells`, `derivación permitida al año: ${R.n} derecho${R.n === 1 ? '' : 's'} (permiso, licencia, declaración o adjudicado) en ${R.wellsWith} de ${sys.wells.length} pozos`)}</div></div>
      <div class="fact"><div class="v">${pct == null ? '–' : fmt(pct) + '%'}</div><div class="l">${pct == null ? tx('pumping can\'t be compared: no metered pumping or no permitted amount', 'no se puede comparar el bombeo: no hay bombeo medido o cantidad permitida') : tx(`of it pumped in ${sys._pumpLast} (${fmt(sys._pumpAf, 1)} AF from the ${sys._nPump} metered wells)`, `de ella bombeado en ${sys._pumpLast} (${fmt(sys._pumpAf, 1)} acre-pies de los ${sys._nPump} pozos con medidor)`)}</div></div>
    </div>
    <div style="overflow-x:auto;margin-top:10px"><table class="wells"><thead><tr><th>${tx('Water right', 'Derecho')}</th><th>${tx('Status', 'Estado')}</th><th>${tx('Use', 'Uso')}</th><th>AF/${tx('yr', 'año')}</th><th>${tx('On supply wells', 'En los pozos')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">${tx(`From OSE's water-right records (All OSE Water Right Records), by the POD record of each supply well's OSE record; a right on several wells counts once. The amount is the right's total diversion, which can also cover wells that aren't this system's. Pumping is from the metered wells only, so the share is a floor when some wells have no meter. Greyed rows aren't counted: any status other than permit, license, declaration or adjudicated (applications, cancelled rights and other OSE codes), and rights of 0 AF.`, `De los registros de derechos de agua de la OSE (All OSE Water Right Records), por el registro de punto de derivación de cada pozo; un derecho en varios pozos cuenta una vez. La cantidad es la derivación total del derecho, que puede cubrir también pozos que no son de este sistema. El bombeo es solo de los pozos con medidor, así que la proporción es un mínimo cuando algunos pozos no tienen medidor. Las filas en gris no se cuentan: cualquier estado distinto de permiso, licencia, declaración o adjudicado (solicitudes, derechos cancelados y otros códigos de la OSE) y los derechos de 0 acre-pies.`)}</p></div>`;
}
function backgroundHtml(sys){
  const items = [];
  const li = (h, body) => items.push(`<div class="bg-item"><h4>${h}</h4>${body}</div>`);
  // where it sits: planning region, basin, regulations
  const where = [];
  if(sys.wpr) where.push(tx('Water planning region ', 'Región de planificación del agua ') + esc(sys.wpr) + (WPR_NAMES[sys.wpr] ? ' · ' + esc(WPR_NAMES[sys.wpr]) : ''));
  if(sys.basins) where.push(tx('OSE declared groundwater basin: ', 'Cuenca de agua subterránea declarada por la OSE: ') + esc(sys.basins.join(', ')));
  if(sys.rcac) where.push(tx('RCAC regionalization: ', 'Regionalización de RCAC: ') + esc(sys.rcac));
  if(sys.dww) where.push(ext(dwwUrl(sys), tx('NMED Drinking Water Watch', 'Drinking Water Watch de NMED')) + tx(' (compliance, sampling, violations)', ' (cumplimiento, muestreo, infracciones)'));
  if(where.length) li(tx('Where it sits', 'Dónde está'), '<ul>' + where.map(x => `<li>${x}</li>`).join('') + '</ul>');
  if(sys.regs && sys.regs.length) li(tx('OSE water-right rules at its supply wells', 'Reglas de la OSE sobre derechos de agua en sus pozos'), '<ul>' + sys.regs.map(i => { const r = D.regs[i] || {};
    return `<li><b>${esc(r.name)}</b>${r.type ? ' · ' + esc(r.type) : ''}${r.date ? ' · ' + esc(r.date.slice(0, 4)) : ''}${r.req ? `<small class="blk">${esc(r.req)}</small>` : ''}${r.doc ? `<small class="blk">${esc(r.doc)}</small>` : ''}</li>`; }).join('') + '</ul>');
  // wildfire
  if(sys.fires || sys.hpcc) li(tx('Wildfire', 'Incendios forestales'), '<ul>' + (sys.hpcc ? `<li><b>${tx('One of the water systems OSE lists for the Hermits Peak-Calf Canyon fire (2022)', 'Uno de los sistemas de agua que la OSE lista para el incendio Hermits Peak-Calf Canyon (2022)')}</b></li>` : '') +
    (sys.fires || []).map(f => `<li>${esc(f[0] || tx('Unnamed fire', 'Incendio sin nombre'))} ${f[1]}${f[2] ? ' · ' + fmt(f[2]) + tx(' acres', ' acres') : ''}: ${tx('inside its perimeter', 'dentro de su perímetro')} — ${esc(f[3].join(', '))}</li>`).join('') + '</ul>' +
    `<p class="hint">${tx('Supply wells, springs and intakes inside a fire perimeter since 2000 (NIFC). Burned watersheds raise sediment, ash and runoff for years; a fire upstream of a spring or intake matters too but isn\'t measured here.', 'Pozos, manantiales y tomas dentro del perímetro de un incendio desde 2000 (NIFC). Las cuencas quemadas aumentan los sedimentos, la ceniza y la escorrentía durante años; un incendio aguas arriba de un manantial o una toma también importa, pero aquí no se mide.')}</p>`);
  // community: colonias and social vulnerability
  const com = [];
  if(sys.colonias) com.push(tx('Colonia: ', 'Colonia: ') + sys.colonias.map(c => `<b>${esc(c[0])}</b>${c[1] || c[2] ? ` <small>(HUD: ${tx('water', 'agua')} ${esc(c[1] || '?')}, ${tx('sewer', 'drenaje')} ${esc(c[2] || '?')})</small>` : ''}`).join(', ') + tx(' — colonias qualify for set-aside funding (Colonias Infrastructure Fund, USDA, CDBG).', ' — las colonias califican para fondos reservados (Colonias Infrastructure Fund, USDA, CDBG).'));
  if(sys.svi) { const v = sys.svi, th = [tx('socioeconomic', 'socioeconómica'), tx('household', 'hogar'), tx('minority status and language', 'minorías e idioma'), tx('housing and transportation', 'vivienda y transporte')];
    com.push(tx('CDC Social Vulnerability Index for its census tract: ', 'Índice de Vulnerabilidad Social de los CDC para su sector censal: ') + `<b>${fmt(v.all * 100)}</b>` + tx(' (percentile in New Mexico; higher is more vulnerable)', ' (percentil en Nuevo México; más alto es más vulnerable)') +
      `<small class="blk">${v.themes.map((x, i) => x == null ? '' : th[i] + ' ' + fmt(x * 100)).filter(Boolean).join(' · ')} · ${tx('tract', 'sector')} ${esc(v.tract)}</small>`); }
  if(com.length) li(tx('Community', 'Comunidad'), '<ul>' + com.map(x => `<li>${x}</li>`).join('') + '</ul>');
  // funding projects
  if(sys.projects && sys.projects.length){
    const pr = sys.projects.map(p => `<li><b>${esc(p.prog || p.src)}</b>${p.year ? ' ' + esc(p.year) : ''}${p.no ? ' · ' + esc(p.no) : ''} · ${esc(p.name)}${p.amt ? ' · $' + fmt(p.amt) : ''}${p.bal != null && p.amt ? tx(` ($${fmt(p.bal)} unspent)`, ` ($${fmt(p.bal)} sin gastar)`) : ''}${p.req ? tx(` · $${fmt(p.req)} requested`, ` · $${fmt(p.req)} solicitados`) : ''}${p.secured ? `<small class="blk">${esc(p.secured)}</small>` : ''}${p.status ? `<small class="blk">${esc(p.status)}</small>` : ''}<small class="blk">${esc(p.src)} · ${tx('listed as', 'listado como')} “${esc(p.by)}”</small></li>`).join('');
    li(tx('Funding projects', 'Proyectos con financiamiento'), `<ul>${pr}</ul><p class="hint">${tx('NMED Construction Programs Bureau projects (SAP capital outlay, Water Trust Board, Rural Infrastructure Program, state revolving funds) and water infrastructure requests, matched by name and county: check that each is this system.', 'Proyectos de la Oficina de Programas de Construcción de NMED (fondos de capital SAP, Water Trust Board, Rural Infrastructure Program, fondos rotatorios estatales) y solicitudes de infraestructura de agua, enlazados por nombre y condado: confirme que cada uno es de este sistema.')}</p>`);
  }
  // aquifer tests
  const tests = sys.wells.filter(w => w.tests && w._ose && w.ose && w._ose.pod === w.ose.pod);
  if(tests.length) li(tx('Aquifer tests on its supply wells (OSE)', 'Pruebas de acuífero en sus pozos (OSE)'), '<ul>' + tests.map(w => w.tests.map(t => `<li><b>${esc(w.name || w.fid)}</b> (${esc(w._ose.pod)}) · ${esc(t[0] || '')}${t[1] ? ' · ' + esc(t[1]) : ''}${t[2] ? ' · ' + fmt(t[2]) + ' gpm' : ''}${t[3] ? ' · ' + fmt(t[3]) + ' min' : ''}${t[4] ? tx(' · transmissivity ', ' · transmisividad ') + fmt(t[4]) + ' ft²/d' : ''}${t[5] ? tx(' · specific capacity ', ' · capacidad específica ') + fmt(t[5], 1) + ' gpm/ft' : ''}${t[6] ? tx(' · water level ', ' · nivel ') + fmt(t[6]) + ' ft' : ''}${t[7] ? ' · ' + esc(t[7]) : ''}${t[8] ? `<small class="blk">${esc(t[8])}</small>` : ''}</li>`).join('')).join('') + '</ul>' +
    `<p class="hint">${tx('Specific capacity (gallons a minute per foot of drawdown) and transmissivity say how much a well draws down as it pumps: low values leave less room as the water level falls.', 'La capacidad específica (galones por minuto por pie de abatimiento) y la transmisividad dicen cuánto baja el nivel de un pozo al bombear: valores bajos dejan menos margen cuando el nivel baja.')}</p>`);
  // inactive sources
  if(sys.inactive && sys.inactive.length){
    const rows = sys.inactive.map(v => `<tr><td><b>${esc(v.name || v.fid)}</b><small>${esc([v.local, v.fid].filter(Boolean).join(' · '))}</small></td><td>${esc(facTxt(v.type))}${v.water === 'SW' ? tx(' · surface water', ' · agua superficial') : ''}</td><td class="m">${v.depth ? fmt(v.depth) + ' ft' : '–'}</td>
      <td>${v.ose ? v.ose.map(p => `<span class="m">${esc(p)}</span>`).join(', ') : '–'}</td><td>${v.wl ? v.wl.map(i => esc(WL(i).name) + ` <small>(${esc(WL(i).source)}, ${WL(i).first.slice(0, 4)}–${WL(i).last.slice(0, 4)})</small>`).join(', ') : '–'}</td></tr>`).join('');
    li(tx(`Inactive sources (NMED): ${sys.inactive.length}`, `Fuentes inactivas (NMED): ${sys.inactive.length}`), `<div style="overflow-x:auto"><table class="wells"><thead><tr><th>${tx('Source', 'Fuente')}</th><th>${tx('Type', 'Tipo')}</th><th>${tx('Depth', 'Profundidad')}</th><th>${tx('OSE number in its name', 'Número OSE en su nombre')}</th><th>${tx('Water-level well at the spot', 'Pozo con niveles en el lugar')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="hint">${tx('Wells and springs NMED lists as inactive for this system: past sources, some dropped for low yield or quality. A water-level well within ' + D.rules.own_m + ' m is the same spot.', 'Pozos y manantiales que NMED lista como inactivos para este sistema: fuentes anteriores, algunas abandonadas por bajo caudal o calidad. Un pozo con niveles a menos de ' + D.rules.own_m + ' m es el mismo lugar.')}</p>`);
  }
  if(!items.length) return '';
  return `<div class="card" id="card-bg"><h3>${tx('Background', 'Contexto')}<span class="spacer"></span><span class="note noprint">${tx('From the Public Water Data Catalog datasets', 'De los conjuntos de datos del Catálogo Público de Datos del Agua')}${D.catalog ? ' · ' + esc(D.catalog.date) : ''}</span></h3><div class="bg-grid">${items.join('')}</div></div>`;
}
// drought impacts reported in the system's county: NDMC's Drought Impact Reporter and Condition Monitoring Observer Reports, live
const DIR_URL = 'https://services5.arcgis.com/0OTVzJS4K09zlixn/arcgis/rest/services/NDMC_DIR_view/FeatureServer/0/query';
const CMOR_URL = 'https://services5.arcgis.com/0OTVzJS4K09zlixn/arcgis/rest/services/CMOR_Unified_view/FeatureServer/0/query';
const CMOR_WORD = {SeverelyDry: 'severely dry', ModeratelyDry: 'moderately dry', MildlyDry: 'mildly dry', Near_normal: 'near normal', NearNormal: 'near normal', MildlyWet: 'mildly wet', ModeratelyWet: 'moderately wet', SeverelyWet: 'severely wet'};
async function renderImpacts(sys){
  const el = $('imp-body'); if(!el) return; const tok = (S.impTok = (S.impTok || 0) + 1);
  const since = Date.now() - 3 * 365.25 * 864e5, q = (u, p) => fetchT(u + '?' + new URLSearchParams(Object.assign({f: 'json', returnGeometry: 'false'}, p)), null, 30000).then(r => r.json()).then(j => { if(j.error) throw new Error(j.error.message); return j.features.map(f => f.attributes); });
  const cty = String(sys.county || '').replace(/'/g, "''"), sinceD = `DATE '${new Date(since).toISOString().slice(0, 10)}'`;   // hosted layers take dates as DATE literals
  const [dir, cm] = await Promise.allSettled([
    q(DIR_URL, {where: `county_fips='${sys.fips}' AND start_date >= ${sinceD}`, outFields: 'impact_id,title,start_date,water_supply_quality,relief_response_restrictions,total_categories', orderByFields: 'start_date DESC', resultRecordCount: 200}),
    q(CMOR_URL, {where: `state_1='NM' AND county_label='${cty}' AND date_1 >= ${sinceD}`, outFields: 'date_1,dry_wet,description,water_supply,water_impacts', orderByFields: 'date_1 DESC', resultRecordCount: 200})]);
  if(tok !== S.impTok || !$('imp-body')) return;
  const d8 = ms => new Date(ms).toISOString().slice(0, 10), yr = Date.now() - 365.25 * 864e5;
  let h = '';
  if(dir.status === 'fulfilled'){
    const all = dir.value, ws = all.filter(a => a.water_supply_quality), ws1 = ws.filter(a => a.start_date >= yr);
    h += `<div class="find">${tx(`<b>${ws1.length}</b> drought impact${ws1.length === 1 ? '' : 's'} on water supply or quality reported in ${esc(sys.county)} County in the last 12 months (${ws.length} in 3 years; ${all.length} impacts of every kind).`, `<b>${ws1.length}</b> impacto${ws1.length === 1 ? '' : 's'} de la sequía en el suministro o la calidad del agua reportado${ws1.length === 1 ? '' : 's'} en el condado de ${esc(sys.county)} en los últimos 12 meses (${ws.length} en 3 años; ${all.length} impactos de todo tipo).`)}</div>`;
    if(ws.length) h += '<ul class="imp-list">' + ws.slice(0, 12).map(a => `<li><span class="m">${d8(a.start_date)}</span> ${esc(a.title)}</li>`).join('') + '</ul>';
  } else h += `<p class="hint">${tx('The Drought Impact Reporter is not reachable right now.', 'El Drought Impact Reporter no responde en este momento.')}</p>`;
  if(cm.status === 'fulfilled'){
    const all = cm.value, c1 = all.filter(a => a.date_1 >= yr), cnt = {};
    c1.forEach(a => { const k = CMOR_WORD[a.dry_wet] || a.dry_wet || '?'; cnt[k] = (cnt[k] || 0) + 1; });
    h += `<div class="subh">${tx('Condition reports from observers in the county', 'Reportes de condiciones de observadores en el condado')}</div><p class="hint" style="margin-top:2px">${c1.length ? tx(`${c1.length} in the last 12 months: `, `${c1.length} en los últimos 12 meses: `) + Object.entries(cnt).map(([k, n]) => `${esc(k)} ${n}`).join(', ') : tx('None in the last 12 months.', 'Ninguno en los últimos 12 meses.')}</p>`;
    const wr = all.filter(a => a.water_supply || a.water_impacts).slice(0, 5);
    if(wr.length) h += '<ul class="imp-list">' + wr.map(a => `<li><span class="m">${d8(a.date_1)}</span> ${esc(CMOR_WORD[a.dry_wet] || a.dry_wet || '')}: ${esc(String(a.description || [a.water_supply, a.water_impacts].filter(Boolean).join(',').replace(/_/g, ' ').replace(/,/g, ', ')).slice(0, 260))}${String(a.description || '').length > 260 ? '…' : ''}</li>`).join('') + '</ul>';
  }
  el.innerHTML = h;
}
function renderDetail(){
  const el = $('panel'), sys = S.byId.get(S.sel); if(!sys) return;
  S.view = null; destroyCharts();
  if(S.ref == null || !refList(sys).some(r => r.i === S.ref)) S.ref = refDefault(sys);
  const trig = trigOf(sys.id), open = S.openCands || (S.openCands = new Set());
  const rows = sys.wells.map((w, wi) => {
    const o = w._ose, key = srcKey(sys, w), ch = choices()[key], cands = (w.cand || []).filter(c => !o || c.pod !== o.pod), intake = intakeOf(sys, w);
    let h = `<tr><td><b>${esc(w.name || 'Supply well')}</b><small>${esc(w.fid)}${w.water === 'SW' ? ' · surface water' : ''}${w.avail ? ' · ' + esc(AVAIL[w.avail] || w.avail) : ''}</small></td>
      <td><span class="m">${w.depth ? fmt(w.depth) + ' ft' : '–'}</span><small>${w.swl ? 'static ' + fmt(w.swl) + ' ft' + (w.swl_date ? ' (' + w.swl_date.slice(0, 4) + ')' : '') : ''}</small>${w.unit ? `<small title="Geologic unit, from the ${esc(w.unit_from || 'records')}">${esc(unitTxt(unitCodes(w.unit)))}</small>` : ''}</td>
      <td>${o ? `<b class="m">${esc(o.pod)}</b> ${howTag(o)}<small>${esc([o.use, o.depth ? fmt(o.depth) + ' ft deep' : '', screens(o), o.plss ? 'located by PLSS section' : '', o.year ? 'drilled ' + o.year : ''].filter(Boolean).join(' · '))}</small>`
        : `<span style="color:var(--muted)">${ch && ch.pod === null ? 'rejected by you' : 'no record matched'}</span>`}
        ${cands.length ? `<div class="noprint"><button class="linkbtn" data-cands="${wi}">${open.has(key) ? 'Hide' : 'Show'} ${cands.length} unconfirmed record${cands.length === 1 ? '' : 's'} nearby</button></div>` : ''}
        ${o && o.how !== 'accepted' ? `<div class="noprint"><button class="linkbtn" data-reject="${wi}" title="This OSE record is not this supply well">Not this well</button></div>` : ''}
        ${ch ? `<div class="noprint"><button class="linkbtn" data-undo="${wi}">Undo my choice</button></div>` : ''}</td>
      <td class="m">${o && o.pump ? lastPump(o) : (o && o.metered ? '<span style="color:var(--muted)">metered, no readings</span>' : '–')}</td>
      <td>${w._own.length ? w._own.map(i => `<button class="linkbtn" data-ref="${i}" title="Show its readings in the chart">${esc(WL(i).name)}</button>`).join(', ') : '<span style="color:var(--muted)">no</span>'}</td>
      <td class="noprint"><input type="number" data-intake="${wi}" aria-label="Pump intake depth for ${esc(w.name || 'supply well')}, ft" value="${intake == null ? '' : intake}" placeholder="ft" title="Pump intake depth, ft below land surface, from the operator. Left blank, nothing is guessed: the bottom of the screen (or of the well) is used instead and labelled as such."></td></tr>`;
    if(open.has(key)) cands.forEach(c => { h += `<tr class="cand"><td colspan="2">${fmt(c.m)} m away${c.owner_match ? ' · <b>owner matches</b>' : ''}${c.depth_match ? ' · <b>depth matches</b>' : ''}${c.id_note ? ' · <b>' + esc(c.id_note) + '</b>' : ''}</td>
        <td><span class="m">${esc(c.pod)}</span> <small>${esc([c.owner, c.use, c.depth ? fmt(c.depth) + ' ft deep' : '', screens(c), c.plss ? 'PLSS-located' : ''].filter(Boolean).join(' · '))}</small></td>
        <td class="m">${c.pump ? lastPump(c) : '–'}</td><td colspan="2" class="noprint"><button class="btn mini" data-accept="${wi}" data-pod="${esc(c.pod)}">This is the well</button></td></tr>`; });
    return h;
  }).join('');
  const refs = refList(sys);
  const ownDiff = r => { const o = sys.own.find(x => x[0] === r.i); return o ? ownDepthDiff(sys, o) : null; };
  const refText = r => { const w = WL(r.i); return `${esc(w.name)} · ${r.own ? 'supply well' : 'nearby, ' + dist(r.d)} · ${w.first.slice(0, 4)}–${w.last.slice(0, 4)}${w.depth ? ' · ' + fmt(w.depth) + ' ft deep' : ''}${w.units.length ? ' · ' + unitTxt(w.units) : ''}${!r.own && DEPTH_WORD[r.sim] ? ' · ' + DEPTH_WORD[r.sim] : ''}${r.own && ownDiff(r) ? ' · depth differs from the supply well' : ''}${!r.own && S.wl[r.i][6] < 3 ? ' · too few readings for a status' : ''}`; };
  const refOpts = refs.map(r => `<option value="${r.i}" ${r.i === S.ref ? 'selected' : ''}>${refText(r)}</option>`).join('');
  const extra = S.refExtra || (S.refExtra = new Set()); [...extra].forEach(i => { if(i === S.ref || !refs.some(r => r.i === i)) extra.delete(i); });
  const others = refs.filter(r => r.i !== S.ref);
  const alsoHtml = others.length ? `<section class="lv-also noprint" aria-labelledby="lv-also-h">
      <div class="also-head"><h4 id="lv-also-h">Compare wells on the chart</h4><span class="also-n" id="lv-also-n">${extra.size} of ${others.length} added</span>
        <span class="spacer"></span><button type="button" class="btn small" id="lv-also-all" ${extra.size === others.length ? 'disabled' : ''}>+ Add all ${others.length}</button><button type="button" class="btn small" id="lv-also-clear" ${extra.size ? '' : 'disabled'}>✕ Clear all</button></div>
      <p class="hint">Tick wells to draw them on the chart with the one chosen above: its supply wells and the wells within ${Math.max(S.f.radius, 1)} mi. The status and triggers stay with the chosen well; added wells are for comparison, in their own colours, with the same reading filter.</p>
      <div class="also-list" role="group" aria-label="Wells to add to the chart">${others.map(r => `<label><input type="checkbox" data-also="${r.i}" ${extra.has(r.i) ? 'checked' : ''}> <span>${refText(r)}</span></label>`).join('')}</div></section>` : '';
  const refNow = refs.find(r => r.i === S.ref), wNow = refNow ? WL(refNow.i) : null, dNow = refNow && refNow.own ? ownDiff(refNow) : null;
  const pumpYrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b);
  const dmTxt = sys._dm == null ? (S.droughtErr ? 'not reachable' : 'loading…') : sys._dm < 0 ? 'none this week' : 'D' + sys._dm + ' ' + DM_NAMES[sys._dm];
  $('panel-head').innerHTML = `<div class="ph"><div><h2>${esc(sys.name)}</h2><div class="sub">${esc(sys.id)} · ${esc([sys.city, sys.county + ' County'].filter(Boolean).join(', '))}${sys.office ? ' · NMED ' + esc(sys.office) : ''}${sys.type !== 'C' ? ' · ' + esc(TYPE_NAMES[sys.type] || sys.type) + ' system' : ''}${TM.has(sys.id) ? ' · Thornburg Monitoring' : ''}${cands().has(sys.id) ? ' · candidate' : ''}</div></div>
      <div class="spacer"></div><div class="acts noprint"><button class="btn small ${cands().has(sys.id) ? 'on' : ''}" id="btn-cand" title="Mark this system for the project's shortlist of candidate systems (kept in this browser)">${cands().has(sys.id) ? '★ Candidate' : '☆ <span class="dsk">Add to candidates</span><span class="mob-t">Candidate</span>'}</button>
        <button class="btn small" id="btn-board" title="One printed page for a board or council: the three statuses, the water-level chart, next steps, where to get help, and room for notes">Board<span class="dsk"> summary</span></button>
        <button class="btn small" id="btn-print" title="A printable summary of every tab (or save it as a PDF from the print dialog); it doubles as a data review for the operator">Print<span class="dsk"> summary</span></button>
        <button class="btn small mob-only" id="btn-onmap" title="Show this system on the map">Map</button>
        <button class="btn small" id="btn-unsel" title="Close this system and show every system listed">✕ <span class="dsk">Clear selection</span><span class="mob-t">Clear</span></button></div></div>`;
  $('pane-overview').innerHTML = `
  <div class="card">
    <div class="facts">
      <div class="fact"><div class="v">${fmt(sys.pop)}</div><div class="l">people served · ${sys.size} system${sys.mdw ? ' · mutual domestic' : ''}</div></div>
      <div class="fact"><div class="v">${sys.wells.length}</div><div class="l">supply wells and springs (NMED) · ${sys._nOse} matched to an OSE well record · ${sys._nPump} metered</div></div>
      <div class="fact"><div class="v">${sys.store_gal ? fmt(sys.store_gal) : '–'}</div><div class="l">gallons of storage (NMED)${(() => { const sd = storageDays(sys); return sd ? ` · ${sdTxt(sd)} of average use in ${sd.year}${sd.partial ? ` (${sys._nPump} of ${sys.wells.length} wells metered)` : ''}` : ''; })()}</div></div>
      <div class="fact"><div class="v">${sys._pumpAf == null ? '–' : (sys._pumpFlags.length ? '<span class="pflag">⚠</span> ' : '') + fmt(sys._pumpAf, 1) + ' AF'}</div><div class="l">${sys._pumpAf == null ? 'no metered pumping found' : 'pumped in ' + sys._pumpLast + (sys._gpcd ? ' · ' + fmt(sys._gpcd) + ' gal/person/day' : '') + (sys._nPump < sys.wells.length ? ' (metered wells only)' : '') + (sys._pumpFlags.length ? '<br>Check: ' + esc(sys._pumpFlags.join('; ')) + ' (Pumping tab)' : '')}</div></div>
      <div class="fact"><div class="v">${dmChip(sys._dm)}</div><div class="l">Drought Monitor: ${esc(dmTxt)}${droughtDate() ? ' (map of ' + droughtDate() + ')' : ''}</div></div>
      <div class="fact"><div class="v"><span class="tag ${sys._mon}">${sys._mon === 'near' ? dist(sys._nearest[1]) : MON_WORD[sys._mon]}</span></div><div class="l">monitoring: ${sys._mon === 'own' ? 'water levels are measured in one of its supply wells' : sys._mon === 'near' ? 'no supply well measured; nearest other well measured in or after ' + S.f.since : esc(gapTxt(sys))}</div></div>
    </div>
  </div>
  <div class="card noprint" id="card-next-moved"><h3>Next steps and where to get help</h3>
    <p class="hint">${tx('These are on the <b>System support</b> tab, together with RCAC in New Mexico and NM Rural Water Association programs.', 'Esto está en la pestaña <b>Apoyo al sistema</b>, junto con RCAC en Nuevo México y los programas de la Asociación de Agua Rural de Nuevo México.')}
    <button type="button" class="linkbtn" data-goto-tab="support">${tx('Open System support ›', 'Abrir Apoyo al sistema ›')}</button></p></div>
  <div class="card">
    <h3>Supply wells and springs<span class="spacer"></span><span class="note noprint">OSE records are matched within ${D.rules.match_m} m, or within ${D.rules.confirm_m} m when the owner names the system and the depth agrees</span></h3>
    <div style="overflow-x:auto"><table class="wells"><thead><tr><th>Supply well (NMED)</th><th>Depth</th><th>OSE well record</th><th>Metered pumping</th><th title="A well with water-level readings at this supply well">Water levels measured</th><th class="noprint">Pump intake</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint noprint">Choices you make here (accepting a nearby record, rejecting a match, intake depths, triggers) are kept in this browser; <b>Well matches (CSV)</b> lists the matches for every system listed.</p>
  </div>
  ${backgroundHtml(sys)}
`;
  $('pane-levels').innerHTML = `
  <div class="card">
    <h3>Water levels and drought triggers<span class="spacer"></span><button class="btn mini noprint" data-png="lv-canvas" title="Save the chart as an image">PNG</button></h3>
    ${refs.length ? `<div class="refpick noprint"><label for="lv-ref">Well to chart</label><select id="lv-ref">${refOpts}</select>
      ${wNow ? `<span class="ref-info"><span class="tag ${refNow.own ? 'own' : 'near'}">${refNow.own ? 'supply well' : 'nearby'}</span> ${esc(wNow.source)} · ${refNow.own ? esc(refNow.how) : dist(refNow.d) + ' away'} · ${esc(depthTxt(wNow))}${wNow.units.length ? ' · ' + esc(unitTxt(wNow.units)) : ''}${!refNow.own && DEPTH_WORD[refNow.sim] && refNow.sim !== 'unknown' ? ' · ' + DEPTH_WORD[refNow.sim] : ''} · ${fmt(wNow.n)} readings${wNow.twins.length ? ` · <b title="Records within 10 m of the same depth are one well">one well, ${wNow.twins.length + 1} records: ${esc(wNow.source)} ${esc(wNow.name)}${wNow.twins.map(t => `, ${esc(t[0])} ${esc(t[2])} (${fmt(t[3])})`).join('')}</b>` : ''}${dNow ? ` · <b class="up">recorded ${fmt(dNow.wl)} ft deep, the supply well ${fmt(dNow.sup)} ft: ${String(refNow.how).startsWith('NMBGMR lists') ? 'one of the two records is likely wrong' : 'check they are the same well'}</b>` : ''}</span>` : ''}</div>` : ''}
    ${alsoHtml}
    ${depthNote(sys)}
    <div class="tools noprint">
      <label>Show <select id="lv-years"><option value="10">10 years</option><option value="20">20 years</option><option value="40">40 years</option><option value="0">whole record</option></select></label>
      <label title="Years whose readings set the normal range (blank: the whole record)">Baseline <input type="number" id="lv-bfrom" placeholder="from" value="${trig.baseFrom ?? ''}"> – <input type="number" id="lv-bto" placeholder="to" value="${trig.baseTo ?? ''}"></label>
      ${USDM ? `<label title="Shade the weeks when the Drought Monitor puts at least half of the chosen area (below) in moderate drought (D1) or worse"><input type="checkbox" id="lv-shade" ${store.get('swsShade', true) ? 'checked' : ''}> Shade drought weeks</label>` : ''}
      <label title="Readings qualified as pumping or affected, and readings far below the well's usual winter level, are left out"><input type="checkbox" id="lv-drop" ${trig.dropPumped ? 'checked' : ''}> Leave out pumped readings</label>
      <span class="spacer"></span><button class="btn mini" id="lv-csv">Readings and status (CSV)</button>
    </div>
    <div class="chartbox"><canvas id="lv-canvas"></canvas><div class="chart-empty" id="lv-empty" hidden></div></div>
    <p class="hint" id="lv-also-note" aria-live="polite"></p>
    <div class="status-row"><div id="lv-status"></div><div class="trig" id="lv-trig"></div></div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <p>Each point is the mean of one month's readings at the chosen well, in feet below land surface (deeper is lower on the chart). Readings come live from the NM Unified Water Data API.</p>
      <ul><li>The green band is the middle of the well's own history for that time of year (or for the whole record, for wells measured once or twice a year); the dashed lines are the watch, warning and critical levels. The latest reading is not part of its own baseline.</li>
      <li>A nearby well shows the aquifer around the system, not the supply well itself. A supply well often reads deeper while it pumps; such readings are left out unless you turn that off.</li>
      <li>Triggers here are planning values to agree with the operator, not regulatory limits.</li></ul>
    </details>
  </div>
`;
  $('pane-drought').innerHTML = `
  <div class="card" id="card-precip">
    <h3>Precipitation and the drought indicator<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="pr-canvas" title="Save the precipitation chart">Precipitation PNG</button> <button class="btn mini" data-png="cmp-canvas" title="Save the comparison chart" id="cmp-png">Comparison PNG</button> <button class="btn mini" id="pr-csv">Precipitation and comparison (CSV)</button></span></h3>
    <div class="tools noprint">
      <label title="Water years (October to September, the default in every NM water app), or calendar years"><select id="pr-year"><option value="wy">Water years (Oct–Sep)</option><option value="cy">Calendar years</option></select></label>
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
      <p>Share of the area in each category every week since 2000 (D0 abnormally dry to D4 exceptional drought; each band includes the worse ones). County and state figures are the Drought Monitor's own; HUC-10 figures are measured from its weekly maps over the New Mexico part of each HUC-10 (through 2026-10-27 by the Drought vs Groundwater Level Dashboard on a 450 m grid, since then by this tool on the map polygons; the two agree within a few points). The history is stored with this tool and updated every Friday, the day after the Drought Monitor's Thursday release; the current week on the map and in the list is fetched live.</p>
      <ul><li>Counties match local hazard-mitigation plans; the HUC-10 is closer to the system's own watershed.</li>
      <li>The Drought Monitor blends precipitation, soil moisture, streamflow and impacts; it is not a groundwater measure. Deep aquifers can lag it by years, which the precipitation comparison above helps to judge.</li></ul>
      <p>The U.S. Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the United States Department of Agriculture, and the National Oceanic and Atmospheric Administration.</p>
    </details>
  </div>
`);
  $('pane-drought').insertAdjacentHTML('beforeend', `
  <div class="card" id="card-impacts">
    <h3>${tx('Drought impacts reported in the county', 'Impactos de la sequía reportados en el condado')}</h3>
    <div id="imp-body"><p class="hint">${tx('Loading the Drought Impact Reporter…', 'Cargando el Drought Impact Reporter…')}</p></div>
    <details class="how noprint"><summary>${tx('How to read this, how it\'s made, and its limits', 'Cómo leer esto, cómo se hace y sus límites')}</summary>
      <p>${tx('Read live from the National Drought Mitigation Center: the Drought Impact Reporter (impacts gathered from news, agencies and the public, filed by county) and Condition Monitoring Observer Reports (what volunteers see). Water-supply impacts are the ones NDMC tags as water supply or quality.', 'Leído en vivo del National Drought Mitigation Center: el Drought Impact Reporter (impactos recopilados de noticias, agencias y el público, archivados por condado) y los Condition Monitoring Observer Reports (lo que ven los voluntarios). Los impactos en el suministro son los que NDMC etiqueta como suministro o calidad del agua.')}</p>
      <ul><li>${tx('Reports are counted where they are filed: a statewide emergency is filed under every county, and a quiet county may simply have no reporters.', 'Los reportes se cuentan donde se archivan: una emergencia estatal se archiva en cada condado, y un condado sin reportes puede simplemente no tener observadores.')}</li></ul>
    </details>
  </div>`);
  $('pane-support').innerHTML = `
  <div class="card tb-card"><h3>${tx('Thornburg Foundation', 'Fundación Thornburg')}</h3>
    <p>${tx('This tool was built with the support of the <a href="https://www.thornburgfoundation.org/initiatives/water" target="_blank" rel="noopener">Thornburg Foundation\'s Water initiative</a>. The foundation is a Santa Fe family foundation, founded in 1999, that funds New Mexico organisations over the long run rather than one project at a time.',
      'Esta herramienta se construyó con el apoyo de la <a href="https://www.thornburgfoundation.org/initiatives/water" target="_blank" rel="noopener">iniciativa de Agua de la Fundación Thornburg</a>. La fundación es una fundación familiar de Santa Fe, creada en 1999, que financia a organizaciones de Nuevo México a largo plazo y no proyecto por proyecto.')}</p>
    <p class="hint">${tx('Its water work aims at a state where water is secure and decisions rest on science: better water governance, resilience in the basins under most strain, more capacity in under-resourced communities, and the data to decide with. Two of those strands are under this page — the aquifer mapping and monitoring it has helped fund, and the Water Data Act, which is why the water levels here can be read live from one state API. The <b>Thornburg Monitoring</b> network in Area Filter is its own set of systems.',
      'Su trabajo en agua apunta a un estado donde el agua sea segura y las decisiones se apoyen en la ciencia: mejor gobernanza del agua, resiliencia en las cuencas bajo mayor presión, más capacidad en comunidades con pocos recursos, y los datos para decidir. Dos de esas líneas están debajo de esta página — el mapeo y monitoreo de acuíferos que ha ayudado a financiar, y la Ley de Datos del Agua, que es la razón por la que los niveles de agua aquí se pueden leer en vivo desde una sola API estatal. La red <b>Monitoreo Thornburg</b> en el Filtro de área es su propio conjunto de sistemas.')}</p>
  </div>
  <div class="card" id="card-next"><h3>Next steps and where to get help</h3><div id="next-steps"></div>
    <h4 class="ns-help"><label for="ns-notes">${tx('Notes and priorities', 'Notas y prioridades')}</label></h4>
    <textarea id="ns-notes" class="ns-notes" rows="4" placeholder="${tx('Your priorities, decisions and who is doing what. Kept in this browser for this system and printed on the Board summary.', 'Sus prioridades, decisiones y quién hace qué. Se guardan en este navegador para este sistema y se imprimen en el Resumen para la junta.')}">${esc(sysNotes(sys.id))}</textarea>
    <div class="hint" id="ns-notes-saved" aria-live="polite"></div></div>
  <div class="card"><h3>${tx('RCAC in New Mexico', 'RCAC en Nuevo México')}</h3>
    <div id="rcac-box"><p class="hint">${tx('Reading RCAC\'s New Mexico layers…', 'Leyendo las capas de Nuevo México de RCAC…')}</p></div>
    <ul class="help-list">${RCAC_LINKS.map(([t, u, tes, d, des]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(tx(t, tes))}</a>: ${esc(tx(d, des))}</li>`).join('')}</ul>
  </div>
  <div class="card"><h3>${tx('NM Rural Water Association', 'Asociación de Agua Rural de Nuevo México')}</h3>
    <p class="hint">${tx('Free technical assistance and training for New Mexico systems, and the association most small systems here belong to. (505) 884-1031.', 'Asistencia técnica y capacitación gratuitas para los sistemas de Nuevo México, y la asociación a la que pertenece la mayoría de los sistemas pequeños de aquí. (505) 884-1031.')}</p>
    <ul class="help-list">${NMRWA_LINKS.map(([t, u, tes, d, des]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(tx(t, tes))}</a>: ${esc(tx(d, des))}</li>`).join('')}</ul>
  </div>
`;
  $('pane-pumping').innerHTML = `
  <div class="card">
    <h3>Metered pumping (OSE)<span class="spacer"></span>${sys._pumpYrs.size ? '<button class="btn mini noprint" data-png="pump-canvas" title="Save the chart">PNG</button> <button class="btn mini noprint" id="pump-csv">Pumping (CSV)</button>' : ''}</h3>
    ${pumpYrs.length ? `<div class="chartbox short"><canvas id="pump-canvas"></canvas></div>
      <p class="hint">Diversion-meter totals by OSE accounting year from the State Engineer's NMWRRS reports, for the ${sys._nPump} OSE ${sys._nPump === 1 ? 'record' : 'records'} with meter readings that OSE holds in this system's name${sys._nWellPump < sys._nPump ? ' (' + sys._nWellPump + ' of them matched to a supply well NMED lists, the rest recorded by OSE under the system\'s own name)' : ''}, with the meter readings the OSE Meter Harvester flags as bad left out (see the checks below)${S.partialYr && pumpYrs.includes(S.partialYr) ? `; ${S.partialYr} is a partial year` : ''}. ⚠ marks years with flagged readings. Gallons per person per day uses NMED's population served. Change: ${esc(sys._pumpChg == null ? sys._pumpChgWhy || 'too few years' : (sys._pumpChg > 0 ? '+' : '') + fmt(sys._pumpChg) + '%, ' + sys._pumpChgWhy)}.</p>${podsCountedHtml(sys)}`
      : `<p class="hint" style="margin:0">No metered pumping was found for this system's matched OSE records.${sys._nOse < sys.wells.length ? ' Some supply wells have no matched OSE record; accepting the right one in the Overview tab adds its meter readings.' : ''}</p>${podsCountedHtml(sys)}`}
  </div>
  ${waterRightsHtml(sys)}
  ${pumpYrs.length ? stateCmpHtml(sys) : ''}${pumpCmpHtml(sys)}${pumpYrs.length ? pumpChecksHtml(sys) : ''}
  <div id="print-foot">Printed ${today} from the NM Small Water Systems Drought Tool. Sources: NMED Drinking Water Bureau sources (active and inactive); NM Office of the State Engineer Waters-to-Wells records, water-right records, aquifer tests, basins and regulations, and NMWRRS meter reports; NIFC fire perimeters; HUD colonias; CDC Social Vulnerability Index; NMED Construction Programs Bureau projects; NDMC Drought Impact Reporter; NM Unified Water Data API water levels; U.S. Drought Monitor (NDMC, USDA, NOAA). Triggers are screening values set for planning, not regulatory limits.</div>`;
  if($('lv-ref')) $('lv-ref').addEventListener('change', e => { S.ref = +e.target.value; renderDetail(); });
  const alsoN = () => { const n = S.refExtra.size, tot = el.querySelectorAll('input[data-also]').length, c = $('lv-also-n'); if(c) c.textContent = n + ' of ' + tot + ' added';
    if($('lv-also-clear')) $('lv-also-clear').disabled = !n; if($('lv-also-all')) $('lv-also-all').disabled = n === tot; };
  el.querySelectorAll('input[data-also]').forEach(inp => inp.addEventListener('change', () => { const i = +inp.dataset.also; inp.checked ? S.refExtra.add(i) : S.refExtra.delete(i); alsoN(); renderLevels(); }));
  if($('lv-also-clear')) $('lv-also-clear').addEventListener('click', () => { S.refExtra.clear(); el.querySelectorAll('input[data-also]').forEach(x => { x.checked = false; }); alsoN(); renderLevels(); });
  if($('lv-also-all')) $('lv-also-all').addEventListener('click', () => { el.querySelectorAll('input[data-also]').forEach(x => { x.checked = true; S.refExtra.add(+x.dataset.also); }); alsoN(); renderLevels(); });
  document.querySelectorAll('[data-goto="filters"]').forEach(x => x.addEventListener('click', () => { shut('side', false); mview('side'); sideTab('filters'); const f = $('f-dtol'); if(f){ f.scrollIntoView({block: 'center'}); f.focus(); } }));
  $('lv-years').value = String(trig.years);
  $('lv-years').addEventListener('change', e => { setTrig(sys.id, {years: +e.target.value}); renderLevels(); });
  const setBase = () => { const a = $('lv-bfrom').value, b = $('lv-bto').value; setTrig(sys.id, {baseFrom: a === '' ? null : +a, baseTo: b === '' ? null : +b}); renderLevels(); };
  $('lv-bfrom').addEventListener('change', setBase); $('lv-bto').addEventListener('change', setBase);
  $('lv-drop').addEventListener('change', e => { setTrig(sys.id, {dropPumped: e.target.checked}); renderLevels(); });
  $('lv-csv').addEventListener('click', levelsCsv);
  $('pr-year').value = store.get('swsWY2', 'wy'); $('pr-year').addEventListener('change', e => { store.set('swsWY2', e.target.value); renderPrecip(); });
  $('pr-k').value = store.get('swsK', 'best'); $('pr-k').addEventListener('change', e => { store.set('swsK', e.target.value); renderPrecip(); });
  $('pr-detrend').addEventListener('change', e => { store.set('swsDetrend', e.target.checked); renderPrecip(); });
  $('pr-csv').addEventListener('click', precipCsv);
  if(USDM){ $('dm-csv').addEventListener('click', usdmCsv); $('lv-shade').addEventListener('change', e => { store.set('swsShade', e.target.checked); renderLevels(); }); setupUsdmArea(sys); }
  if($('pump-csv')) $('pump-csv').addEventListener('click', () => pumpCsv(sys));
  if($('pump-qc-csv')) $('pump-qc-csv').addEventListener('click', () => downloadCsv(`pumping_checks_${sys.id}.csv`, pumpQcCsv([sys])));
  el.querySelectorAll('[data-png]').forEach(b => b.addEventListener('click', () => savePng(b.dataset.png, sys)));
  $('btn-print').addEventListener('click', doPrint); $('btn-board').addEventListener('click', printBoard); renderNextSteps(); renderRcac(sys);
  { const ta = $('ns-notes'), id = sys.id; let t = null; const save = () => { clearTimeout(t); setSysNotes(id, ta.value); $('ns-notes-saved').textContent = tx('Saved in this browser.', 'Guardado en este navegador.'); };
    ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(save, 400); }); ta.addEventListener('blur', save); }
  $('btn-cand').addEventListener('click', () => { setCand(sys.id, !cands().has(sys.id)); renderList(); renderDetail(); });
  $('btn-unsel').addEventListener('click', clearSel); $('btn-onmap').addEventListener('click', () => mview('map'));
  el.querySelectorAll('[data-ref]').forEach(b => b.addEventListener('click', () => { S.ref = +b.dataset.ref; renderDetail(); if(b.closest('#pane-overview')) setTab('levels'); }));
  el.querySelectorAll('[data-goto-tab]').forEach(b => b.addEventListener('click', () => { setTab(b.dataset.gotoTab); const c = $('card-next'); if(c) c.scrollIntoView({block: 'start'}); }));
  el.querySelectorAll('[data-cands]').forEach(b => b.addEventListener('click', () => { const k = srcKey(sys, sys.wells[+b.dataset.cands]); open.has(k) ? open.delete(k) : open.add(k); renderDetail(); }));
  el.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.accept]), {pod: b.dataset.pod, at: today}); refresh(); toast('Accepted ' + b.dataset.pod + ' as this supply well\'s OSE record'); }));
  el.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.reject]), {pod: null, at: today}); refresh(); }));
  el.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => { setChoice(srcKey(sys, sys.wells[+b.dataset.undo]), undefined); refresh(); }));
  el.querySelectorAll('[data-intake]').forEach(inp => inp.addEventListener('change', () => { setIntake(sys, sys.wells[+inp.dataset.intake], inp.value); renderLevels(); }));
  renderFocusMap(sys); renderUsdm(); renderLevels(); renderPumping(sys); setupPumpCmp(sys); renderImpacts(sys);
}
// the depth the "close to the bottom" trigger is measured to: the pump intake depth when one is entered for the supply well (better,
// but rarely known), else the total depth of the well: the OSE well record's, else NMED's, else the water-level well's. Nothing is
// guessed. For a nearby well it does not apply: its bottom says nothing about the system's well.
function floorOf(w, ref){
  const o = w._ose, wl = ref != null ? WL(ref) : null;
  if(o && o.depth) return {ft: o.depth, from: 'bottom of the well (OSE ' + o.pod + ')', short: 'Bottom of well'};
  if(w.depth) return {ft: w.depth, from: 'bottom of the well (NMED)', short: 'Bottom of well'};
  if(wl && wl.depth) return {ft: wl.depth, from: 'bottom of the well (' + wl.source + ')', short: 'Bottom of well'};
  return null;
}
function intakeForRef(sys, ref){
  if(ref === undefined) ref = S.ref;
  const w = sys.wells.find(w => w._own.includes(ref)); if(!w) return null;
  const v = intakeOf(sys, w); if(v != null) return {ft: v, from: 'pump intake', short: 'Pump intake', entered: true};
  const f = floorOf(w, ref); return f ? Object.assign({entered: false}, f) : {ft: null, from: ''};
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
  const accent = cssv('--accent'), muted = cssv('--muted'), ink = cssv('--ink-2'), warn = cssv('--warn'), watch = cssv('--watch'), crit = cssv('--crit');
  const tEnd = nowDec(), t1 = series[series.length - 1].t, t0 = trig.years ? Math.max(Math.floor(series[0].t), Math.floor(tEnd - trig.years)) : Math.floor(series[0].t), shown = series.filter(p => p.t >= t0 - 1e-9);
  const BL = baseline(series.slice(0, -1), trig.baseFrom, trig.baseTo), cache = new Map();
  const bandAt = m => { if(!cache.has(m)){ const v = BL.forMonth(m); cache.set(m, v.length >= MIN_BASE ? {lo: pct(v, .25), w: pct(v, .75)} : null); } return cache.get(m); };
  const band = [];
  if(BL.seasonal){ for(let y = Math.floor(t0); y <= Math.floor(tEnd); y++) for(let m = 1; m <= 12; m++){ const t = y + (m - 0.5) / 12; if(t < t0 - 0.5 / 12 || t > tEnd + 0.5 / 12) continue; const b = bandAt(m); if(b) band.push({t, ...b}); } }
  else { const b = bandAt(1); if(b) band.push({t: t0, ...b}, {t: tEnd, ...b}); }
  const ds = [];
  if(band.length){
    ds.push({label: BL.seasonal ? 'Typical range for the time of year (middle half)' : 'Typical range (middle half of the record)', data: band.map(b => ({x: b.t, y: b.lo})), borderWidth: 0, pointRadius: 0, fill: false, order: 9});
    ds.push({label: '_hi', data: band.map(b => ({x: b.t, y: b.w})), borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: hexA(accent, .16), order: 9});
  }
  if(st.trend){ const T = st.trend, tc = cssv(LEVEL_VAR[st.trendLevel] || '--muted');
    ds.push({label: `Trend ${T.from}–${T.to}: ${T.slope > 0 ? 'falling' : 'rising'} ${fmt(Math.abs(T.slope), 2)} ft/yr${T.p > TREND_P ? ' (not significant)' : ''}`, data: [{x: T.t0, y: T.ic + T.slope * T.t0}, {x: T.t1, y: T.ic + T.slope * T.t1}], borderColor: tc, borderWidth: 2.4, borderDash: T.p > TREND_P ? [5, 4] : [], pointRadius: 0, fill: false, order: 3}); }
  ds.push({label: 'Monthly depth to water', data: shown.map(p => ({x: p.t, y: p.v})), borderColor: hexA(ink, .55), borderWidth: 1, pointRadius: shown.length > 300 ? 0 : 2.5, pointBackgroundColor: accent, pointBorderColor: accent, tension: 0, order: 2,
    segment: {borderColor: c => (c.p1.parsed.x - c.p0.parsed.x) > 3 ? 'transparent' : undefined}});
  const lastP = series[series.length - 1], lc = cssv(LEVEL_VAR[st.level] || '--muted');
  ds.push({label: 'Latest reading', data: [{x: lastP.t, y: lastP.v}], pointRadius: 6, pointStyle: 'rectRot', borderColor: lc, backgroundColor: lc, showLine: false, order: 1});
  const hline = (label, y, color, dash) => ds.push({label, data: [{x: t0, y}, {x: tEnd, y}], borderColor: color, borderWidth: 1.6, borderDash: dash, pointRadius: 0, fill: false, order: 7});
  if(intake && intake.ft){
    hline(intake.short + ' ' + fmt(intake.ft) + ' ft', intake.ft, cssv('--ink-1'), []);
    [['btWatch', 'Watch', watch], ['btWarn', 'Warning', warn], ['btCrit', 'Critical', crit]].forEach(([k, l, c]) => { const q = trig[k]; if(q != null && q !== '' && isFinite(q)) hline(`${l}: within ${q}% of the ${intake.entered ? 'intake depth' : 'well depth'}`, intake.ft * (1 - q / 100), c, [6, 4]); });
  }
  S.view = {t0, t1: tEnd};
  S.lvChart = new Chart(cv.getContext('2d'), {type: 'line', data: {datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
    plugins: {swsSync: {on: true}, swsShade: {on: !!($('lv-shade') && $('lv-shade').checked)}, legend: {labels: {color: ink, usePointStyle: true, boxWidth: 10, filter: (it, d) => !it.text.startsWith('_') && !d.datasets[it.datasetIndex].noLegend}},
      tooltip: {filter: it => !it.dataset.label.startsWith('_'), callbacks: {title: it => it.length ? decLabel(it[0].parsed.x) : '', label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(1)} ft`}}},
    scales: {x: timeAxis(t0, tEnd),
      y: {reverse: true, afterFit: fitY, ticks: {color: muted}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: 'Depth to water (ft below land surface)', color: muted}}}}});
  // status text
  const w = WL(i), ref = refList(sys).find(r => r.i === i), lbl = {normal: 'Normal', notsig: 'Not significant', watch: 'Watch', warning: 'Warning', critical: 'Critical', none: st.stale ? 'No current status' : 'No status'}[st.level];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], win = m => [mon[(m + 10) % 12], mon[m - 1], mon[m % 12]].join('–');
  const bYrs = (trig.baseFrom || trig.baseTo) ? `${trig.baseFrom || 'start'}–${trig.baseTo || 'end'}` : 'the whole record';
  const dd = ref && ref.own ? (o => o ? ownDepthDiff(sys, o) : null)(sys.own.find(x => x[0] === i)) : null;
  let why = `<b>Latest reading:</b> ${esc(lastP.last)}, ${fmt(lastP.v, 1)} ft below land surface at ${esc(w.name)}${ref && ref.own ? ' (one of the system\'s supply wells)' : ref ? ', a nearby well ' + dist(ref.d) + ' from the system' : ''}.`
    + (dd ? ` <b>Check:</b> this water-level well is the supply well (${tieTxt(sys.own.find(x => x[0] === i))}), but its record says ${fmt(dd.wl)} ft deep and the supply well's ${fmt(dd.sup)} ft; ${String((sys.own.find(x => x[0] === i) || [])[2]).startsWith('NMBGMR lists') ? 'one of the two records is likely wrong.' : 'they may be different wells, or one record is wrong.'}` : '');
  const T = st.trend, part = l => l ? ` → <b>${esc(LEVEL_WORD[l] || l)}</b>` : '';
  if(T) why += `<br><b>Trend, last ${trig.trendYears} years:</b> ${T.slope > 0 ? 'falling' : 'rising'} ${fmt(Math.abs(T.slope), 2)} ft/yr (${T.from}–${T.to}${T.ext ? `, reaching back past ${trig.trendYears} years to have 6 readings` : ''}, ${T.n} monthly values, Theil-Sen; Mann-Kendall p = ${T.p < .001 ? '<0.001' : T.p.toFixed(3)} ${T.n >= 8 ? ` (allowing for neighbouring readings being alike${T.f > 1.05 ? ', which made the test ' + fmt(T.f, 1) + ' times as demanding' : ''})` : ' (too few readings to allow for neighbouring readings being alike)'}${T.p > TREND_P ? ', not statistically significant: it needs p ≤ ' + TREND_P : ''})${part(st.trendLevel)}.${st.thin ? ` <b>Few readings:</b> this rate rests on only ${T.n} readings (the page marks a Warning or Critical status from fewer than ${THIN_N}). Treat it as a lead to check with a visit or another reading, not as a finding.` : ''}${st.trendLevel === 'notsig' ? ` The rate is past the <i>${esc(LEVEL_WORD[st.trendRate])}</i> limit, but the readings are too scattered (or too few) to be sure the water is really falling at that rate. It could be a real decline: more readings, or a longer record, will tell.` : ''}`;
  else why += `<br><b>Trend:</b> too few readings (6 monthly values over at least 3 years are needed, within ${2 * trig.trendYears} years at most).`;
  if(st.above != null) why += `<br><b>Water above the ${esc(intake.from)}:</b> ${fmt(st.above, 1)} ft of ${fmt(st.bottom)} ft, ${fmt(st.leftPct, 1)}% of the depth${part(st.bottomLevel)}.${intake.entered ? '' : ' The pump sits higher than the bottom, so it runs short sooner: enter its intake depth in the Overview tab if it is known.'}`;
  else if(intake && !intake.ft) why += '<br>No well depth or pump depth is known for this well, so the closeness to the bottom is not checked. Enter the pump intake depth in the Overview tab to add it.';
  else if(!intake) why += '<br>This is a nearby well, not one of the system\'s supply wells, so only its trend is used (its bottom says nothing about the system\'s wells).';
  if(st.rank != null) why += `<br><span class="hint">For context (not a trigger): deeper than ${fmt(st.rank)}% of the ${st.nBase} ${st.seasonal ? win(lastP.m) + ' ' : ''}readings from ${bYrs}.</span>`;
  if(st.stale) why = `<b>No current status:</b> the latest reading is ${Math.floor(st.ageMonths / 12)} years old (it would have been <i>${esc(LEVEL_WORD[st.levelThen] || st.levelThen)}</i> then).<br>` + why;
  else if(st.ageMonths > 12) why += `<br><span class="up">The latest reading is ${Math.floor(st.ageMonths / 12)} year${st.ageMonths >= 24 ? 's' : ''} old.</span>`;
  stEl.innerHTML = `<div class="status ${st.level}"><div class="lvl"><i style="background:var(${LEVEL_VAR[st.level]})"></i>${lbl}</div><div class="why">${why}<span id="why-dm"></span><span id="why-precip"></span>${st.level === 'critical' || st.level === 'warning' ? `<br><button type="button" class="linkbtn noprint" data-goto-tab="support">Next steps and where to get help ›</button>` : ''}</div></div>`;
  stEl.querySelectorAll('[data-goto-tab]').forEach(b => b.addEventListener('click', () => { setTab(b.dataset.gotoTab); const c = $('card-next'); if(c) c.scrollIntoView({block: 'start'}); }));
  whyDm();
  const dot = l => `<span class="dot" style="background:var(${LEVEL_VAR[l]})"></span>`;
  const own = trigOwn(sys.id), base = trigBase();
  const num = (k, label, min, max, step) => `<input type="number" data-t="${k}" aria-label="${label}${own.includes(k) ? ' (this system\'s own value)' : ''}" min="${min}" ${max ? `max="${max}"` : ''} step="${step || 'any'}" value="${trig[k] == null ? '' : trig[k]}" placeholder="–"${own.includes(k) ? ` class="own" title="This system's own value (the starting value is ${base[k] == null ? 'blank' : base[k]})"` : ''}>`;
  trEl.innerHTML = `<table>
    <tr><td colspan="2" class="grp">Trend over the last ${num('trendYears', 'Years of readings for the trend', 3, 50, 1)} years</td></tr>
    <tr><td>${dot('watch')}Watch</td><td>falling faster than ${num('trWatch', 'Watch: falling faster than, ft per year', 0)} ft/yr</td></tr>
    <tr><td>${dot('warning')}Warning</td><td>falling faster than ${num('trWarn', 'Warning: falling faster than, ft per year', 0)} ft/yr</td></tr>
    <tr><td>${dot('critical')}Critical</td><td>falling faster than ${num('trCrit', 'Critical: falling faster than, ft per year', 0)} ft/yr</td></tr>
    <tr><td colspan="2" class="grp" title="Measured to the pump intake instead when its depth is entered in the Overview tab">Near the bottom of the well (supply wells)</td></tr>
    <tr><td>${dot('watch')}Watch</td><td>within ${num('btWatch', 'Watch: water within this percent of the depth from the bottom', 0, 100)}% of its depth</td></tr>
    <tr><td>${dot('warning')}Warning</td><td>within ${num('btWarn', 'Warning: water within this percent of the depth from the bottom', 0, 100)}%</td></tr>
    <tr><td>${dot('critical')}Critical</td><td>within ${num('btCrit', 'Critical: water within this percent of the depth from the bottom', 0, 100)}%</td></tr>
  </table>
  <div class="trig-acts noprint"><button type="button" class="btn small" id="trig-all" title="Make the values in this table the starting values for every system that has no value of its own">Use these for every system</button>${own.length ? '<button type="button" class="btn small" id="trig-reset" title="Drop this system\'s own values and use the starting values">Back to the starting values</button>' : ''}</div>
  <p class="hint">${own.length ? `<b>Outlined:</b> this system's own value${own.length === 1 ? '' : 's'}; the rest are the starting values. ` : 'These are the starting values for every system. '}Starting values: from the project lead, to set with each system's operator; a blank box leaves that level out. The status is the more severe of the two. A trend is significant when the Mann-Kendall test puts it at p ≤ ${TREND_P}; one past a limit that isn't significant shows as <i>not significant</i>, not as normal. Kept in this browser for this system, printed with the summary and saved with Your choices.</p>`;
  trEl.querySelectorAll('input[data-t]').forEach(inp => inp.addEventListener('change', () => { const s = inp.value.trim(), v = s === '' ? null : +s;
    if(s !== '' && !isFinite(v)) return; if(inp.dataset.t === 'trendYears' && !(v >= 3)) { inp.value = trig.trendYears; return; }
    setTrig(sys.id, {[inp.dataset.t]: v}); renderLevels(); }));
  $('trig-all').addEventListener('click', () => { const b = {}; TRIG_LIMITS.forEach(k => { b[k] = trig[k] == null ? null : trig[k]; }); setTrigBase(b);
    const all = store.get('swsTrig', {}); if(all[sys.id]){ TRIG_LIMITS.forEach(k => delete all[sys.id][k]); store.set('swsTrig', all); }
    renderLevels(); updateLvlCells(); renderFacets(); scheduleLvl(); scheduleSummary();
    toast('These triggers are now the starting values for every system without its own. Save as file (Systems tab) to share them.'); });
  if($('trig-reset')) $('trig-reset').addEventListener('click', () => { const all = store.get('swsTrig', {}); if(all[sys.id]){ TRIG_LIMITS.forEach(k => delete all[sys.id][k]); store.set('swsTrig', all); } S.lvl.delete(sys.id); setTimeout(queueLevels); renderLevels(); updateLvlCells(); toast('This system uses the starting values again'); });
  S.layers.ref.clearLayers();   // the chart well: a plain ring (status colours stay off the map)
  [[5, '#fff'], [2.2, MAPC.ink]].forEach(([wt, c]) => L.circleMarker([w.lat, w.lon], {radius: 10, color: c, weight: wt, fill: false, interactive: false}).addTo(S.layers.ref));
  addedWells(sys, trig, token);
  renderPrecip(); renderUsdm();
}
// the wells added to the chart for comparison: loaded live (each once, shared with the list), drawn in a fixed categorical order of colours
const ADD_PAL = {light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']};
const ADD_LEGEND_MAX = 8;   // more added wells than this: their names leave the chart legend (each one's colour is shown in the list instead)
async function addedWells(sys, trig, token){
  S.extraSeries = [];
  const ex = [...(S.refExtra || [])].filter(i => i !== S.ref), note = $('lv-also-note'); if(note) note.innerHTML = '';
  document.querySelectorAll('#pane-levels .also-list .sw').forEach(x => x.remove());
  if(!ex.length || !S.lvChart) return;
  const pal = ADD_PAL[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'], col = k => pal[k % pal.length], many = ex.length > ADD_LEGEND_MAX;
  ex.forEach((i, k) => { const w = WL(i); [[4, '#fff'], [2, col(k)]].forEach(([wt, c]) => L.circleMarker([w.lat, w.lon], {radius: 8, color: c, weight: wt, fill: false, interactive: false}).addTo(S.layers.ref)); });
  if(note) note.textContent = `Loading ${ex.length} added well${ex.length === 1 ? '' : 's'}…`;
  const res = await Promise.all(ex.map(i => readingsOf(i).then(rs => ({i, rs}), e => ({i, err: String(e.message || e)}))));
  if(token !== S.lvToken || !S.lvChart) return;
  const t0 = S.view ? S.view.t0 : -Infinity, failed = [], noYears = [], noPass = []; let drawn = 0;
  res.forEach(({i, rs, err}, k) => { const w = WL(i), ref = refList(sys).find(r => r.i === i);
    if(err){ failed.push(`${w.name} (${err})`); return; }
    const ser = monthly(rs, trig.dropPumped), sh = ser.filter(p => p.t >= t0 - 1e-9); S.extraSeries.push({i, series: ser});
    if(!sh.length){ (ser.length ? noYears : noPass).push(w.name); return; }
    drawn++;
    const box = document.querySelector(`#pane-levels .also-list input[data-also="${i}"]`);
    if(box) box.insertAdjacentHTML('afterend', `<span class="sw" style="background:${col(k)}" title="Its colour on the chart" aria-hidden="true"></span>`);
    S.lvChart.data.datasets.push({noLegend: many, label: `${w.name} (${ref && ref.own ? 'supply well' : ref ? 'nearby, ' + dist(ref.d) : 'added'})`, data: sh.map(p => ({x: p.t, y: p.v})), borderColor: col(k), backgroundColor: col(k), borderWidth: many ? 1 : 1.4, pointRadius: many || sh.length > 300 ? 0 : 2, tension: 0, order: 4,
      segment: {borderColor: c => (c.p1.parsed.x - c.p0.parsed.x) > 3 ? 'transparent' : undefined}}); });
  S.lvChart.update('none');
  if(!note) return;
  const group = (list, what) => list.length ? `<details class="also-miss"><summary>${list.length} ${list.length === 1 ? 'well has' : 'wells have'} ${what}</summary>${list.map(esc).join(', ')}</details>` : '';
  note.innerHTML = `${drawn} added well${drawn === 1 ? '' : 's'} drawn${many ? ` (their colours are shown in the list above; the legend names only the chosen well when more than ${ADD_LEGEND_MAX} are added)` : ''}. The status is for ${esc(WL(S.ref).name)}; added wells are for comparison.`
    + group(noYears, 'no readings in the years shown') + group(noPass, 'no readings that pass the reading filter') + group(failed, 'readings that could not be loaded');
}
// the pumping data checks for one system: what was checked, what was found, and what was left out
// ---- pumping compared with the state: the central tendencies of every metered system in a reference group, statewide (whatever is
// chosen in the left panel), against which one system, or the systems listed, can be read. Figures outside the plausible range the pumping
// checks call unlikely (under 20 or over 1,000 gallons per person per day, usually a meter or population problem) are flagged but
// counted like the rest (the user's rule, Nov 30: nothing is left out for its amount). The median, middle half and ranks are not pulled
// far by a few extreme values, which keeps the comparison robust without leaving anything out.
const quant = (a, q) => { if(!a.length) return NaN; const s = Float64Array.from(a).sort(), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const PUMP_MEASURES = [
  {k: 'gpcd', t: 'Gallons per person per day', unit: 'gal/person/day', v: s => s._gpcd, ok: v => isFinite(v) && v >= 0, odd: v => v < PUMP_CHECK.lowGpcd || v > PUMP_CHECK.highGpcd, f: v => fmt(v),
    how: 'the latest complete metered year, over NMED\'s population served'},
  {k: 'chg', t: 'Pumping change', unit: '%', v: s => s._pumpChg, ok: v => isFinite(v), f: v => (v > 0 ? '+' : '') + fmt(v) + '%',
    how: 'the latest three years against the three before (or two against two), as in the list'},
  {k: 'af', t: 'Pumped in the latest complete year', unit: 'AF', v: s => s._pumpAf, ok: v => v >= 0, f: v => fmt(v, v < 10 ? 1 : 0) + ' AF',
    how: 'acre-feet, matched and metered supply wells only; it grows with the system, so read it against the same size class'},
];
// the reference groups: the project's scope statewide, and the system's own EPA size class (community systems)
const SIZE_RANGE = {'very small': '25–500 people', small: '501–3,300 people', medium: '3,301–10,000 people', large: '10,001–100,000 people', 'very large': 'over 100,000 people'};
// every supply well (not counting surface-water intakes) has a metered, matched OSE record: its gallons per person are not understated
// every supply well has a meter of its own. Deliberately the per-well count, not the POD count: a system can have more
// metered PODs than supply wells (extra PODs OSE records under its name), and that is not the same as nothing being left out.
const fullyMetered = s => { const n = s.wells.filter(w => w.water !== 'SW').length; return n > 0 && s._nWellPump >= n; };
const REF_GROUPS = {
  scope: {t: 'all small and very small community systems (up to 3,300 people)', test: s => s.type === 'C' && s.pop <= SCOPE_POP},
  full: {t: 'small and very small community systems with every supply well metered (nothing left out of the total)', test: s => s.type === 'C' && s.pop <= SCOPE_POP && fullyMetered(s)},
  size: sz => ({t: `${sz} community systems only (${SIZE_RANGE[sz] || sz})`, test: s => s.type === 'C' && s.size === sz}),
};
function pumpRefOf(key, test){
  if(S.pumpRef && S.pumpRef.has(key)) return S.pumpRef.get(key);
  const rs = S.sys.filter(s => test(s) && s._pumpYrs.size), out = {systems: rs.length};
  PUMP_MEASURES.forEach(m => { const v = rs.map(m.v).filter(x => x != null && m.ok(x));
    out[m.k] = {n: v.length, vals: Float64Array.from(v).sort(), med: median(v), q1: quant(v, .25), q3: quant(v, .75), p10: quant(v, .1), p90: quant(v, .9)}; });
  if(S.pumpRef) S.pumpRef.set(key, out); return out;
}
const refScope = () => pumpRefOf('scope', REF_GROUPS.scope.test);
const refSize = sz => pumpRefOf('size:' + sz, REF_GROUPS.size(sz).test);
const refFull = () => pumpRefOf('full', REF_GROUPS.full.test);
// share of the reference values below v (ties count half), as a whole percent
function pctRank(v, st){ const a = st.vals; if(!a.length) return null; let lo = 0, eq = 0; for(const x of a){ if(x < v) lo++; else if(x === v) eq++; } return Math.round(100 * (lo + eq / 2) / a.length); }
// a strip: the middle 80% as a line, the middle half as a box, the median as a tick, this system as a dot
function stripSvg(st, v, m){
  if(!st.n) return '';
  const span = (st.p90 - st.p10) || Math.abs(st.med) || 1; let lo = st.p10, hi = st.p90, off = 0;
  if(v != null && isFinite(v)){ if(v < lo - span){ off = -1; } else if(v > hi + span){ off = 1; } else { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  const pad = (hi - lo) * .06 || 1; lo -= pad; hi += pad;
  const W = 300, x = t => off && t === v ? (off < 0 ? 8 : W - 8) : 8 + (t - lo) / (hi - lo) * (W - 16);
  return `<svg class="strip" viewBox="0 0 ${W} 30" aria-hidden="true">
    <line x1="${x(st.p10)}" x2="${x(st.p90)}" y1="15" y2="15" class="s-line"/>
    <rect x="${x(st.q1)}" y="8" width="${Math.max(1, x(st.q3) - x(st.q1))}" height="14" rx="3" class="s-box"/>
    <line x1="${x(st.med)}" x2="${x(st.med)}" y1="5" y2="25" class="s-med"/>
    ${v != null && isFinite(v) ? (off ? `<path d="M${x(v)} 15 l${-off * 9} -6 v12 z" class="s-dot"/>` : `<circle cx="${x(v)}" cy="15" r="6" class="s-dot"/>`) : ''}
    ${m.k === 'chg' && lo < 0 && hi > 0 ? `<line x1="${x(0)}" x2="${x(0)}" y1="2" y2="28" class="s-zero"/>` : ''}</svg>`;
}
function stateCmpHtml(sys){
  const G = [['scope', REF_GROUPS.scope.t, refScope()], ['full', REF_GROUPS.full.t, refFull()]]; if(sys.type === 'C' && sys.size) G.push(['size', REF_GROUPS.size(sys.size).t, refSize(sys.size)]);
  const rows = PUMP_MEASURES.map(m => {
    const v = m.v(sys), has = v != null && isFinite(v), ok = has && m.ok(v), st0 = G[0][2][m.k];
    const lines = G.map(([k, t, R]) => { const st = R[m.k]; if(!st.n) return `<li>No ${esc(t)} have this figure.</li>`;
      const r = ok ? pctRank(v, st) : null;
      return `<li><b>${esc(t.charAt(0).toUpperCase() + t.slice(1))}</b> (${st.n} with this figure): median ${m.f(st.med)}, middle half ${m.f(st.q1)} to ${m.f(st.q3)}${r != null ? `. This system is ${r >= 50 ? 'higher than ' + r : 'lower than ' + (100 - r)}% of them` : ''}.</li>`; }).join('');
    return `<div class="cmp-row"><div class="cmp-h"><b>${esc(m.t)}</b><span class="cmp-v">${has ? esc(m.f(v)) : '–'}</span></div>
      ${stripSvg(st0, ok ? v : null, m)}
      <ul class="cmp-l">${!has ? '<li>No figure for this system.</li>' : m.odd && m.odd(v) ? `<li class="up">⚠ Unlikely: under ${fmt(PUMP_CHECK.lowGpcd)} or over ${fmt(PUMP_CHECK.highGpcd)} gallons per person per day is usually a meter, unit or population problem (see the checks below). It is counted and ranked like the others; read it with care.</li>` : ''}${lines}</ul></div>`; }).join('');
  return `<div class="card" id="state-cmp"><h3>Compared with the state</h3>
    <p class="hint" style="margin:0 0 8px">Statewide, whatever is chosen in the left panel. Each strip shows all metered small and very small community systems in New Mexico: the line spans the middle 80%, the box the middle half, the tick the median; the dot is this system.</p>
    ${rows}
    <details class="how noprint"><summary>How to read this</summary><ul>${PUMP_MEASURES.map(m => `<li><b>${esc(m.t)}:</b> ${esc(m.how)}.</li>`).join('')}
      <li>Only matched, metered supply wells count, for this system and for the others alike, so systems with unmetered wells read low. Every figure counts. Figures under ${fmt(PUMP_CHECK.lowGpcd)} or over ${fmt(PUMP_CHECK.highGpcd)} gallons per person per day are flagged as unlikely (usually a meter, unit or population problem) but not left out; the median and middle half are hardly moved by a few such values. A figure far outside the middle 80% is drawn as an arrow at the end of the strip.</li>
      <li>"Higher than 72%" means 72% of the systems in that group have a lower figure. The groups are statewide, whatever is chosen in the left panel; the Summary tab compares the systems listed with the state.</li></ul></details></div>`;
}
function pumpChecksHtml(sys){
  const yrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b), pods = sysPods(sys).filter(o => o && o.pump);
  const minor = {}; pods.forEach(o => Object.entries(o.anom_minor || {}).forEach(([k, n]) => { minor[k] = (minor[k] || 0) + n; }));
  const A = sys._anoms, fixed = sys._pumpFixed;
  const flagsHtml = sys._pumpFlags.length ? `<ul class="checks-found">${sys._pumpFlags.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : '<p class="hint" style="margin:4px 0 0">Nothing found: no flagged readings in the last six years, a recent last year and a plausible use per person.</p>';
  const fixedHtml = fixed.length ? `<div class="subh">Years whose total was corrected (${fixed.length})</div><div class="scroll-x" tabindex="0" role="region" aria-label="Years whose total was corrected (table, scrolls sideways)"><table class="wells mini-t"><thead><tr><th>OSE year</th><th>As reported (OSE)</th><th>Used here</th><th>Difference</th></tr></thead><tbody>${fixed.slice().reverse().map(y => { const r = sys._pumpRep.get(y) || 0, c = sys._pumpYrs.get(y); return `<tr><td class="m">${y}</td><td class="m">${fmt(r, 2)} AF</td><td class="m">${fmt(c, 2)} AF</td><td class="m">${(c - r > 0 ? '+' : '') + fmt(c - r, 2)} AF</td></tr>`; }).join('')}</tbody></table></div>` : '';
  const anomHtml = A.length ? `<div class="subh">Flagged meter readings (${A.length})</div><div class="scroll-x" tabindex="0" role="region" aria-label="Flagged meter readings (table, scrolls sideways)"><table class="wells mini-t"><thead><tr><th>OSE year</th><th>OSE record</th><th>What</th><th>Amount</th><th>Explanation</th></tr></thead><tbody>${A.map(a => `<tr><td class="m">${a.y || '–'}</td><td class="m">${esc(a.pod)}<small>${esc(a.d || 'annual total')}</small></td><td title="${esc((ANOM[a.t] || ['', ''])[1])}">${esc(anomName(a.t))}</td><td class="m">${a.af == null ? '–' : fmt(a.af, 2) + ' AF'}</td><td class="x">${esc(a.x)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const minorTxt = Object.keys(minor).length ? `Minor, kept in the totals: ${Object.entries(minor).map(([k, n]) => `${n} ${anomName(k).toLowerCase()}`).join(', ')}.` : '';
  return `<div class="card">
    <h3>Pumping data checks<span class="spacer"></span><button class="btn mini noprint" id="pump-qc-csv">Checks (CSV)</button></h3>
    ${flagsHtml}${fixedHtml}${anomHtml}
    <details class="how noprint"><summary>What is checked and what is left out</summary>
      <ul><li>Every NMWRRS reading on the matched records' diversion meters was screened by the OSE Meter Harvester (pod_explorer.py). Negative entries, false rollovers, spikes and implausible pumping rates are left out of the totals; the years they fall in are marked ⚠. OSE's own yearly total is shown above where it differs from the cleaned total. ${esc(minorTxt)}</li>
      <li>Gallons per person per day below ${PUMP_CHECK.lowGpcd} or above ${PUMP_CHECK.highGpcd} is flagged: usually not every supply well is metered, or the population or a meter's units are off.</li>
      <li>A last metered year more than ${PUMP_CHECK.staleYears} years ago is flagged, and so is a year whose total is more than ${PUMP_CHECK.oddFactor} times, or less than a ${PUMP_CHECK.oddFactor}th of, the system's usual total in the years around it (often a missed or doubled reading the meter screening could not see). Every year stays in the chart and the table.</li>
      <li>The change compares the latest three years with the three before (or two with two, ending in the latest year or the one before), using only the meters that reported in every one of those years, so a meter added, dropped or missing does not read as a change in pumping. An unusual year inside counts like the others and is named in the change's explanation with ⚠.</li>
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
// which meters make up the total, and why each one counts: the reading is only checkable if the system can see its own PODs
function podsCountedHtml(sys){
  const pods = sysPods(sys).filter(o => (o.pump || []).length), ties = podTies(sys);
  if(!pods.length && !ties.length) return '';
  const row = o => {
    const R = pumpRows(o), last = R[R.length - 1];
    return `<tr><td class="m">${esc(o.pod)}</td><td>${o._how === 'well' ? tx('matched to ', 'enlazado a ') + esc(o._well || '') :
      `<span title="${esc(tx('OSE records this point of diversion under this system\'s name. It is not NMED\'s own supply well, so it is counted from the owner on the OSE record.', 'La OSE registra este punto de desvío a nombre de este sistema. No es un pozo de suministro de NMED, así que se cuenta por el titular del registro de la OSE.'))}">${tx('OSE owner names this system', 'el titular en la OSE nombra a este sistema')}</span>${o.owner ? ' <small>' + esc(o.owner) + '</small>' : ''}`}</td>
      <td class="m">${R.length}</td><td class="m">${last ? last.y : '–'}</td></tr>`;
  };
  const tieHtml = ties.map(t => `<p class="hint warn" style="margin:4px 0 0">${tx(
    `OSE's <b>${esc(t.pod)}</b> is owned by "${esc(t.owner || '')}", which fits this system and ${esc(t.sys.filter(x => x.id !== sys.id).map(x => x.name).join(', '))} equally well. Its ${t.af} years of readings are <b>not</b> counted here, because they could as easily be the other system's. Check the OSE record and accept it on the Overview tab if it is this system's.`,
    `El <b>${esc(t.pod)}</b> de la OSE está a nombre de "${esc(t.owner || '')}", que encaja igual de bien con este sistema y con ${esc(t.sys.filter(x => x.id !== sys.id).map(x => x.name).join(', '))}. Sus ${t.af} años de lecturas <b>no</b> se cuentan aquí, porque podrían ser del otro sistema. Revise el registro de la OSE y acéptelo en la pestaña Panorama si es de este sistema.`)}</p>`).join('');
  return `${pods.length ? `<details class="how noprint" style="margin-top:6px"><summary>${tx('Which meters make up the total', 'Qué medidores componen el total')} (${pods.length})</summary>
    <div class="scroll-x" tabindex="0" role="region" aria-label="${esc(tx('Meters counted (table, scrolls sideways)', 'Medidores contados (tabla, se desplaza de lado)'))}"><table class="wells mini-t"><thead><tr><th>${tx('OSE record', 'Registro de la OSE')}</th><th>${tx('Why it counts', 'Por qué cuenta')}</th><th>${tx('Years', 'Años')}</th><th>${tx('Latest', 'Último')}</th></tr></thead><tbody>${pods.map(row).join('')}</tbody></table></div></details>` : ''}${tieHtml}`;
}
function renderPumping(sys){
  const cv = $('pump-canvas'); if(!cv) return;
  const yrs = [...sys._pumpYrs.keys()].sort((a, b) => a - b), pods = sysPods(sys).filter(o => o && o.pump), flagYr = new Set([...sys._anoms.map(a => a.y), ...sys._pumpOdd.keys()]);
  const pal = ['#0f6e63', '#2f7fc1', '#c1652f', '#6b4fa0', '#c9a227', '#1d8fb0', '#7e2418', '#485245'], muted = cssv('--muted'), ink = cssv('--ink-2'), ink1 = cssv('--ink-1');
  const ds = pods.map((o, k) => { const m = new Map(pumpRows(o).map(r => [r.y, r.cln != null ? r.cln : r.rep])); return {type: 'bar', label: o.pod, data: yrs.map(y => m.get(y) || 0), backgroundColor: pal[k % pal.length], stack: 'p', yAxisID: 'y', order: 2}; });
  if(sys.pop > 0) ds.push({type: 'line', label: 'Gallons per person per day', data: yrs.map(y => y === S.partialYr ? null : sys._pumpYrs.get(y) * 325851 / 365 / sys.pop), borderColor: ink1, backgroundColor: ink1, pointRadius: 3, borderWidth: 1.5, yAxisID: 'g', order: 1, spanGaps: true});
  S.pumpChart = new Chart(cv.getContext('2d'), {data: {labels: yrs.map(y => (flagYr.has(y) ? '⚠ ' : '') + y + (y === S.partialYr ? ' (partial)' : '')), datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false,
    plugins: {legend: {labels: {color: ink, boxWidth: 10}}, tooltip: {callbacks: {label: c => `${c.dataset.label}: ${c.parsed.y == null ? '–' : c.parsed.y.toFixed(c.dataset.yAxisID === 'g' ? 0 : 2)} ${c.dataset.yAxisID === 'g' ? 'gal/person/day' : 'AF'}`}}},
    scales: {x: {stacked: true, ticks: {color: muted}, grid: {display: false}}, y: {stacked: true, ticks: {color: muted}, title: {display: true, text: 'Acre-feet', color: muted}, grid: {color: 'rgba(125,136,115,.2)'}},
      g: {position: 'right', ticks: {color: muted}, title: {display: true, text: 'Gal/person/day', color: muted}, grid: {display: false}, beginAtZero: true}}}});
}
// ---- this system's pumping beside other systems of the user's choosing: year by year, per person or in acre-feet ------------------
// Every metered system in the data file is offered, nearest first; any number can be ticked (kept while other systems are opened).
function pumpCmpHtml(sys){
  const sel = S.pumpCmp || (S.pumpCmp = new Set()), m = S.sys.filter(s => s.id !== sys.id && s._pumpYrs.size);
  const km = s => (S.map ? S.map.distance([sys.lat, sys.lon], [s.lat, s.lon]) : 0);
  const opts = m.map(s => [s, km(s)]).sort((a, b) => a[1] - b[1]);
  return `<div class="card" id="pump-cmp"><h3>Compared with other systems<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="pc-canvas" title="Save the chart">PNG</button> <button class="btn mini" id="pc-csv">Yearly figures (CSV)</button></span></h3>
    <div class="tools noprint"><label>Show <select id="pc-what"><option value="gpcd">gallons per person per day</option><option value="af">acre-feet</option></select></label></div>
    <details class="lv-also noprint" ${sel.size ? 'open' : ''}><summary>Choose systems to compare <span id="pc-n">${sel.size ? '(' + [...sel].filter(id => id !== sys.id).length + ' chosen)' : `(${m.length} metered systems, nearest first)`}</span></summary>
      <input type="search" id="pc-q" class="pc-q" placeholder="Find by name, county or PWS ID" aria-label="Find systems to compare">
      <div class="also-list" role="group" aria-label="Systems to compare">${opts.map(([s, d]) => `<label data-q="${esc((s.name + ' ' + s.county + ' ' + s.id).toLowerCase())}"><input type="checkbox" data-pc="${esc(s.id)}" ${sel.has(s.id) ? 'checked' : ''}> ${esc(s.name)} · ${esc(s.county)} · ${dist(d)} · ${fmt(s.pop)} people${s._pumpFlags.length ? ' · ⚠' : ''}</label>`).join('')}</div>
      <p class="hint"><button type="button" class="linkbtn" id="pc-clear">Clear the chosen systems</button></p></details>
    <div class="chartbox short"><canvas id="pc-canvas"></canvas><div class="chart-empty" id="pc-empty" hidden></div></div>
    <div id="pc-table"></div>
    <p class="hint">Metered, matched supply wells only, as everywhere on this tab; ⚠ marks systems with a pumping check to look at (unusual years are drawn as triangles and counted). The partial year ${S.partialYr || ''} is left out. Gallons per person per day uses NMED's population served, so it compares systems of different sizes.</p></div>`;
}
function setupPumpCmp(sys){
  const box = $('pump-cmp'); if(!box) return;
  const n = () => { const k = [...S.pumpCmp].filter(id => id !== sys.id).length; $('pc-n').textContent = k ? '(' + k + ' chosen)' : ''; };
  box.querySelectorAll('input[data-pc]').forEach(inp => inp.addEventListener('change', () => { inp.checked ? S.pumpCmp.add(inp.dataset.pc) : S.pumpCmp.delete(inp.dataset.pc); n(); renderPumpCmp(sys); }));
  $('pc-q').addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); box.querySelectorAll('.also-list label').forEach(l => { l.hidden = !!q && !l.dataset.q.includes(q); }); });
  $('pc-clear').addEventListener('click', () => { S.pumpCmp.clear(); box.querySelectorAll('input[data-pc]').forEach(x => { x.checked = false; }); n(); renderPumpCmp(sys); });
  $('pc-what').value = store.get('swsPcWhat', 'gpcd'); $('pc-what').addEventListener('change', e => { store.set('swsPcWhat', e.target.value); renderPumpCmp(sys); });
  $('pc-csv').addEventListener('click', () => downloadCsv(`pumping_compared_${sys.id}.csv`, S.pcCsv || []));
  renderPumpCmp(sys);
}
function renderPumpCmp(sys){
  const cv = $('pc-canvas'); if(!cv) return; const old = Chart.getChart(cv); if(old) old.destroy();
  const what = $('pc-what').value, list = [sys, ...[...S.pumpCmp].filter(id => id !== sys.id && S.byId.has(id)).map(id => S.byId.get(id))];
  const pal = ADD_PAL[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'], ink = cssv('--ink-1'), muted = cssv('--muted');
  const val = (s, y) => { const af = s._pumpYrs.get(y); return af == null ? null : what === 'af' ? af : s.pop > 0 ? af * 325851 / 365 / s.pop : null; };
  const yrs = [...new Set(list.flatMap(s => [...s._pumpYrs.keys()]))].filter(y => y !== S.partialYr).sort((a, b) => a - b);
  const empty = $('pc-empty');
  if(!yrs.length){ empty.hidden = false; cv.style.display = 'none'; empty.textContent = 'No metered pumping for this system; choose systems above to see theirs.'; }
  else { empty.hidden = true; cv.style.display = '';
    const ds = list.map((s, k) => { const col = k ? pal[(k - 1) % pal.length] : ink;
      return {label: s.name + (k ? '' : ' (this system)'), data: yrs.map(y => ({x: y, y: val(s, y)})), borderColor: col, backgroundColor: col, borderWidth: k ? 1.6 : 2.6, pointRadius: yrs.map(y => s._pumpOdd.has(y) ? 5 : 2.5), pointStyle: yrs.map(y => s._pumpOdd.has(y) ? 'triangle' : 'circle'), spanGaps: false, tension: 0}; });
    new Chart(cv.getContext('2d'), {type: 'line', data: {datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false, interaction: {mode: 'nearest', axis: 'x', intersect: false},
      plugins: {legend: {labels: {color: cssv('--ink-2'), boxWidth: 10}}, tooltip: {callbacks: {title: it => it.length ? String(it[0].parsed.x) : '', label: c => `${c.dataset.label}: ${c.parsed.y == null ? '–' : fmt(c.parsed.y, what === 'af' && c.parsed.y < 10 ? 2 : 0) + (what === 'af' ? ' AF' : ' gal/person/day')}${list[c.datasetIndex]._pumpOdd.has(c.parsed.x) ? ' ⚠ unusual year' : ''}`}}},
      scales: {x: {type: 'linear', ticks: {color: muted, precision: 0, callback: v => String(v)}, grid: {display: false}}, y: {beginAtZero: true, ticks: {color: muted}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: what === 'af' ? 'Acre-feet (OSE year)' : 'Gallons per person per day', color: muted}}}}}); }
  const row = s => `<tr><td class="nm">${esc(s.name)}${s === sys ? ' <small>(this system)</small>' : ''}<small class="blk">${esc(s.county)} · ${fmt(s.pop)} people · ${s._nPump} of ${s.wells.length} wells metered</small></td><td>${s._pumpLast || '–'}</td><td>${s._pumpAf == null ? '–' : fmt(s._pumpAf, s._pumpAf < 10 ? 1 : 0)}</td><td>${s._gpcd == null ? '–' : fmt(s._gpcd) + (s._gpcd < PUMP_CHECK.lowGpcd || s._gpcd > PUMP_CHECK.highGpcd ? ' ⚠' : '')}</td><td>${s._pumpChg == null ? '–' : (s._pumpChg > 0 ? '+' : '') + fmt(s._pumpChg) + '%' + (s._pumpChgOdd && s._pumpChgOdd.length ? ' ⚠' : '')}</td></tr>`;
  $('pc-table').innerHTML = list.length > 1 ? `<div class="scroll-x" tabindex="0" role="region" aria-label="Systems compared (table, scrolls sideways)"><table class="sumt"><thead><tr><th>System</th><th>Latest year</th><th>AF</th><th>Gal/person/day</th><th>Change</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : '';
  S.pcCsv = [['pws_id', 'system_name', 'population', 'ose_year', 'pumped_af', 'gallons_per_person_per_day', 'unusual_year'], ...list.flatMap(s => yrs.filter(y => s._pumpYrs.has(y)).map(y => [s.id, s.name, s.pop, y, +s._pumpYrs.get(y).toFixed(3), s.pop > 0 ? Math.round(s._pumpYrs.get(y) * 325851 / 365 / s.pop) : '', s._pumpOdd.has(y) ? 'yes' : '']))];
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
    const mk = new TriMarker([w.lat, w.lon], r.sim === 'unknown-out' ? {radius: 5.5, color: MAPC.edge, weight: 1.2, fillColor: '#fff', fillOpacity: 1} : {radius: 5.5, color: MAPC.edge, weight: 1, fillColor: r.own ? MAPC.own : MAPC.near, fillOpacity: 1});
    mk.bindTooltip(`<b>${esc(w.name)}</b> · ${r.own ? 'water levels in a supply well' : 'nearby well, ' + dist(r.d)}, ${esc(depthTxt(w))}${w.units.length ? ', ' + esc(unitTxt(w.units)) : ''}${!r.own && DEPTH_WORD[r.sim] && r.sim !== 'unknown' ? ' (' + DEPTH_WORD[r.sim] + ')' : ''}<br>${esc(w.source)} · ${w.first.slice(0, 4)}–${w.last.slice(0, 4)}, ${w.n} readings · click to chart`);
    mk.on('click', () => { if(S.drawing) return; S.ref = r.i; renderDetail(); setTab('levels'); mview('panel'); }); mk.addTo(g);
    if(r.own || r.d < radM * 0.6) pts.push([w.lat, w.lon]); });
  sys.wells.forEach(w => { const mon = w._own.length > 0;
    const mk = new DiaMarker([w.lat, w.lon], mon ? {radius: 6.5, color: '#fff', weight: 1.4, fillColor: MAPC.own, fillOpacity: 1} : {radius: 6.5, color: MAPC.ink, weight: 1.6, fillColor: '#fff', fillOpacity: 1});
    mk.bindTooltip(`<b>${esc(w.name || 'Supply well')}</b> · supply ${w.water === 'SW' ? 'source (surface water)' : 'well'}${w._ose ? '<br>OSE ' + esc(w._ose.pod) : ''}<br>${mon ? 'Water levels: ' + w._own.map(i => esc(WL(i).name)).join(', ') + ' · click to chart' : 'No water-level readings'}`);
    if(mon) mk.on('click', () => { if(S.drawing) return; S.ref = w._own[0]; renderDetail(); setTab('levels'); mview('panel'); });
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
// On a touch screen a chart's labels (the tooltip and the hover line) close 2 seconds after the finger lifts, and at once on a tap
// anywhere else; Chart.js leaves them up until the next tap.
function clearChartTips(){
  Object.values(Chart.instances).forEach(c => { if(c.tooltip && c.tooltip.getActiveElements().length){ c.tooltip.setActiveElements([], {x: 0, y: 0}); c.setActiveElements([]); c.update('none'); } });
  if(hover.t != null){ hover.t = null; Object.values(Chart.instances).forEach(c => { if((c.options.plugins.swsSync || {}).on) c.draw(); }); }
}
if(TOUCH){ let tipT = null; const onChart = e => { const cv = e.target && e.target.closest ? e.target.closest('canvas') : null; return !!(cv && Chart.getChart(cv)); };
  document.addEventListener('touchstart', e => { clearTimeout(tipT); if(!onChart(e)) clearChartTips(); }, {passive: true});
  document.addEventListener('touchend', e => { if(onChart(e)){ clearTimeout(tipT); tipT = setTimeout(clearChartTips, 2000); } }, {passive: true});
  document.addEventListener('scroll', () => { clearTimeout(tipT); clearChartTips(); }, {passive: true, capture: true}); }
Chart.register({id: 'swsLang', beforeUpdate(c){ if(lang() !== 'es') return;
  c.data.datasets.forEach(d => { if(typeof d.label === 'string' && !d._es){ const u = d.label.startsWith('_'), v = esText(u ? d.label.slice(1) : d.label); if(v != null) d.label = (u ? '_' : '') + v; d._es = true; } });
  Object.values(c.options.scales || {}).forEach(a => { if(a && a.title && typeof a.title.text === 'string'){ const v = esText(a.title.text); if(v != null) a.title.text = v; } });
  const t = c.options.plugins && c.options.plugins.title; if(t && typeof t.text === 'string'){ const v = esText(t.text); if(v != null) t.text = v; } }});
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
  a.download = `${sys ? sys.id + '_' : ''}${{'lv-canvas': 'water_levels', 'pr-canvas': 'precipitation', 'cmp-canvas': 'water_level_vs_precipitation', 'k-canvas': 'precipitation_period', 'dm-canvas': 'drought_monitor', 'pump-canvas': 'pumping', 'pc-canvas': 'pumping_compared_with_other_systems', 'sum-lv-canvas': 'water_level_change_by_well_depth', 'sum-rate-canvas': 'water_level_rate_between_periods', 'sum-pump-canvas': 'metered_pumping_by_year'}[id] || id}.png`;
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
  // (NMW.shuffleTest in nm-water-methods.js, shared with the Drought vs Groundwater dashboard: same seed, same answer)
  const T = NMW.shuffleTest(P, all, (k, Q) => { const s = spiK(k, Q), c = s && corr(s.spi); return c ? c.r : null; });
  best.p = T.p;                                          // for the best of the 15 periods
  all.forEach(e => { e.pOne = T.pOne.get(e.k); });       // for one period chosen beforehand
  return {best, all, sgi, years: yv.map(p => p[0]), r95: T.r95};
}
const SURROGATES = NMW.SHUFFLES;   // 300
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
  sysPods(sys).forEach(o => { if(o && o.pump) pumpRows(o).forEach(r => rows.push([o.pod, o._well, r.y, r.rep, r.cln, (o.anom || []).filter(a => a[1] === r.y).map(a => anomName(a[0])).join('; '), r.y === S.partialYr ? 'yes' : ''])); });
  downloadCsv(`pumping_${sys.id}.csv`, rows);
}

// ---- decisions (candidates, accepted and rejected matches, pump intake depths, triggers) --------------------------------------
// Kept in this browser as you make them. "Save as file" writes them as data/project-decisions.js; uploaded with the site, everyone's
// page takes them in once (each time the file changes), and later changes in a browser stay that browser's own.
const DEC_KEYS = {matches: 'swsMatch', intakes: 'swsIntake', triggers: 'swsTrig'};
function mergeDecisions(d, overwrite){
  let n = 0;
  if(d.trigger_defaults && typeof d.trigger_defaults === 'object' && (overwrite || !store.get('swsTrigBase', null))){ setTrigBase(trigFix(d.trigger_defaults)); n++; }
  if(d.triggers && typeof d.triggers === 'object'){ const t = {}; Object.keys(d.triggers).forEach(k => { t[k] = trigFix(d.triggers[k]); }); d = Object.assign({}, d, {triggers: t}); }
  if(Array.isArray(d.candidates)){ const c = cands(); d.candidates.forEach(id => { if(S.byId.has(id) && !c.has(id)){ c.add(id); n++; } }); store.set('swsCand', [...c]); }
  for(const [k, key] of Object.entries(DEC_KEYS)){ const v = d[k]; if(!v || typeof v !== 'object') continue; const cur = store.get(key, {});
    Object.keys(v).forEach(x => { if((overwrite || !(x in cur)) && JSON.stringify(cur[x]) !== JSON.stringify(v[x])){ cur[x] = v[x]; n++; } }); store.set(key, cur); }
  S.choices = null; S.cands = null; return n;
}
function saveDecisions(){
  const trig = {}; Object.entries(store.get('swsTrig', {})).forEach(([k, v]) => { if(v && typeof v === 'object' && Object.keys(v).length) trig[k] = v; });
  const d = {saved: new Date().toISOString(), note: 'Decisions from the NM Small Water Systems Drought Tool', candidates: [...cands()], matches: choices(), intakes: store.get('swsIntake', {}), triggers: trig};
  const base = store.get('swsTrigBase', null); if(base && typeof base === 'object' && Object.keys(base).length) d.trigger_defaults = base;   // "Use these for every system"
  const js = '/* Project decisions for the NM Small Water Systems Drought Tool: candidates, well matches, pump intake depths and triggers.\n'
    + '   Saved from the page with "Save as file". Put it in the site\'s data folder as project-decisions.js and upload it; every\n'
    + '   visitor\'s page then takes these in once. Change the ?v= after project-decisions.js in index.html when you replace it. */\n'
    + '(window.SWS_DATA = window.SWS_DATA || {})["decisions"] = ' + JSON.stringify(d, null, 1) + ';\n';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([js], {type: 'text/javascript'})); a.download = 'project-decisions.js'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast(`Saved ${d.candidates.length} candidates, ${Object.keys(d.matches).length} matches, ${Object.keys(d.intakes).length} intake depths, ${Object.keys(d.triggers).length} systems' triggers${d.trigger_defaults ? ' and the starting triggers' : ''}`);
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

// ---- Drought Monitor history: data/usdm.js (tools/build_drought.py, refreshed every Friday by .github/workflows/drought.yml).
// It drives the Drought Monitor card, the drought-week shading on the hydrograph and the status line. With no data/usdm.js (or no
// pako), none of it shows. --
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
  const c = USDM.c[a], rows = [['# area', a, USDM.names[a]], ['# U.S. Drought Monitor, percent of area in each category or worse (D0 includes D1-D4); HUC-10 figures measured from the weekly maps over the New Mexico part of the HUC-10'], ['week', 'd0_or_worse', 'd1_or_worse', 'd2_or_worse', 'd3_or_worse', 'd4']];
  USDM.dates.forEach((d, i) => rows.push([d, c[0][i], c[1][i], c[2][i], c[3][i], c[4][i]]));
  downloadCsv(`drought_monitor_${a}${sys ? '_' + sys.id : ''}.csv`, rows);
}

// ---- exports and printing ----------------------------------------------------------------------------------------------------
function listCsv(){
  const rows = [['pws_id', 'system_name', 'candidate', 'system_type', 'mutual_domestic', 'county', 'city', 'population', 'size_class', 'storage_gal', 'supply_wells', 'supply_wells_with_ose_record', 'supply_wells_with_metered_pumping', 'metered_ose_records_counted',
    'pumped_af_last_complete_year', 'pumping_year', 'gallons_per_person_per_day', 'pumping_change_pct_last3_vs_prior3', 'pumping_change_basis', 'pumping_checks', 'flagged_meter_readings', 'monitoring', 'supply_wells_with_water_levels', 'nearest_other_well', 'nearest_other_well_source', 'nearest_other_well_mi', 'nearest_other_well_last_reading', 'nearest_other_well_depth_ft', 'supply_well_depths_ft', 'nearby_wells_left_out_different_depth',
    'chart_well', 'water_level_now', 'level_trend_ft_per_yr_plus_rising', 'trend_category_of_depth', 'drought_monitor', 'drought_monitor_date', 'monitoring_radius_mi', 'measured_in_or_after', 'nearby_depth_within_pct', 'supply_well_geologic_units', 'nearest_other_well_geologic_unit', 'nearest_other_well_counted_by', 'nearby_wells_left_out_different_unit', 'nearby_wells_not_counted_unknown_depth', 'gpcd_higher_than_pct_of_nm_small_community', 'pumping_change_higher_than_pct_of_nm_small_community', 'gpcd_higher_than_pct_of_fully_metered_systems', 'water_level_now_from', 'water_level_now_check', 'measured_wells_not_counted',
    'water_rights_af_per_yr', 'water_rights_counted', 'supply_wells_with_water_rights', 'pumped_pct_of_water_rights', 'water_right_files', 'water_planning_region', 'ose_declared_basin', 'ose_regulation_areas',
    'inactive_sources', 'wildfire_at_a_source', 'hermits_peak_calf_canyon_system', 'colonia', 'cdc_svi_percentile', 'svi_census_tract', 'rcac_regionalization', 'funding_projects_matched_by_name', 'aquifer_tests']];
  listRows().forEach(s => { const n = s._nearest ? WL(s._nearest[0]) : null, r = s._ref != null ? WL(s._ref) : null;
    rows.push([s.id, s.name, cands().has(s.id) ? 'yes' : '', TYPE_NAMES[s.type] || s.type, s.mdw ? 'yes' : 'no', s.county, s.city, s.pop, s.size, s.store_gal, s.wells.length, s._nOse, s._nPump,
      s._pumpAf == null ? '' : +s._pumpAf.toFixed(3), s._pumpLast || '', s._gpcd == null ? '' : Math.round(s._gpcd), s._pumpChg == null ? '' : Math.round(s._pumpChg), s._pumpChgWhy, s._pumpFlags.join('; '), s._anoms.length,
      MON_WORD[s._mon], s.own.map(o => WL(o[0]).name).join('; '), n ? n.name : '', n ? n.source : '', n ? +(s._nearest[1] / 1609.344).toFixed(2) : '', n ? n.last : '', n && n.depth ? n.depth : '', s._depths.map(v => Math.round(v)).join('; '), s._nearOut,
      r ? r.name : '', lvlKey(s) || 'not checked yet', s._trend == null ? '' : s._trend, r ? r.cat : '', s._dm == null ? '' : s._dm < 0 ? 'none' : 'D' + s._dm, droughtDate(), S.f.radius, S.f.since, S.f.depthTol || 'any depth',
      unitTxt([...new Set(s.wells.flatMap(w => unitCodes(w.unit)))]), n ? unitTxt(n.units) : '', s._nearest ? (DEPTH_WORD[s._nearest[2]] || 'any depth') : '', s._nearOutUnit || 0, s._nearUnkIn || 0,
      ...['gpcd', 'chg'].map(k => { const m = PUMP_MEASURES.find(x => x.k === k), v = m.v(s); return v != null && m.ok(v) ? pctRank(v, refScope()[k]) : ''; }),
      (v => v != null && PUMP_MEASURES[0].ok(v) ? pctRank(v, refFull().gpcd) : '')(s._gpcd),
      (() => { const L = S.lvl.get(s.id), src = L && L.i != null ? lvSource(s, L.i) : null; return src ? src.t.replace(', depth ?', ', depth not compared') : ''; })(),
      ...(() => { const L = S.lvl.get(s.id), src = L && L.i != null ? lvSource(s, L.i) : null; return [src && src.unk ? src.note : '']; })(),
      (s._recentOut || []).map(o => `${WL(o[0]).name} (${dist(o[1])}, ${WL(o[0]).depth ? fmt(WL(o[0]).depth) + ' ft' : 'depth unknown'}, ${o[2]})`).join('; '),
      ...(() => { const R = rightsOf(s); return [R.n ? +R.af.toFixed(3) : '', R.n, R.wellsWith, R.n && s._pumpAf != null ? Math.round(s._pumpAf / R.af * 100) : '', R.list.map(r => `${r.file} (${r.status} ${r.use} ${r.af == null ? '?' : r.af} AF)`).join('; ')]; })(),
      s.wpr ? s.wpr + (WPR_NAMES[s.wpr] ? ' ' + WPR_NAMES[s.wpr] : '') : '', (s.basins || []).join('; '), (s.regs || []).map(i => (D.regs[i] || {}).name).join('; '),
      (s.inactive || []).length, (s.fires || []).map(f => `${f[0]} ${f[1]}`).join('; '), s.hpcc ? 'yes' : '', (s.colonias || []).map(c => c[0]).join('; '), s.svi ? Math.round(s.svi.all * 100) : '', s.svi ? s.svi.tract : '',
      s.rcac || '', (s.projects || []).length, s.wells.reduce((a, w) => a + (w.tests && w._ose && w.ose && w._ose.pod === w.ose.pod ? w.tests.length : 0), 0)]); });
  downloadCsv('small_water_systems_screening_' + today + '.csv', rows);
}
function matchesCsv(){
  const rows = [['pws_id', 'system_name', 'supply_well_name', 'nmed_source_id', 'latitude', 'longitude', 'nmed_well_depth_ft', 'nmed_static_level_ft', 'nmed_static_level_date',
    'ose_pod', 'match', 'distance_m', 'ose_owner', 'ose_use', 'ose_well_depth_ft', 'screen_top_ft', 'screen_bottom_ft', 'plss_located', 'metered_pumping_years', 'water_level_wells_here', 'your_choice']];
  listRows().forEach(s => s.wells.forEach(w => { const o = w._ose, ch = choices()[srcKey(s, w)];
    rows.push([s.id, s.name, w.name, w.fid, w.lat, w.lon, w.depth, w.swl, w.swl_date, o ? o.pod : '', o ? o.how : 'none', o ? o.m : '', o ? o.owner : '', o ? o.use : '',
      o ? o.depth : '', o ? o.ptop : '', o ? o.pbot : '', o ? (o.plss ? 'yes' : 'no') : '', o && o.pump ? o.pump.map(p => p[0]).join(' ') : '', w._own.map(i => WL(i).name).join('; '),
      ch ? (ch.pod === null ? 'rejected' : 'accepted ' + ch.pod) : '']); }));
  // what cross-referencing the IDs found to check: IDs not in OSE's list, IDs that disagree with a match, wells moved (tools/cross_ids.py)
  const ids = new Set(listRows().map(s => s.id)), rev = ((window.SWS_DATA.systems || {}).id_review || []).filter(r => ids.has(r.system));
  if(rev.length){ rows.push([]); rows.push(['# ID cross-reference review: OSE numbers given by NMBGMR, NMED or the OSE Meter Harvester crosswalk that need a look']);
    rows.push(['pws_id', 'system_name', 'note']); rev.forEach(r => rows.push([r.system, (S.byId.get(r.system) || {}).name || '', r.what])); }
  downloadCsv('small_water_systems_well_matches_' + today + '.csv', rows);
}
function levelsCsv(){
  const sys = S.byId.get(S.sel); if(!sys || S.ref == null || !S.series) return;
  const trig = trigOf(sys.id), st = S.status || {}, w = WL(S.ref), BL = baseline(S.series.slice(0, -1), trig.baseFrom, trig.baseTo), cache = new Map();
  const rows = [['# system', sys.id, sys.name], ['# water-level well', w.name, w.source, w.id], ['# status', st.level, 'latest', st.last ? st.last.last : '', st.last ? +st.last.v.toFixed(2) : ''],
    ['# triggers', `trend over ${trig.trendYears} yr falling faster than: watch ${trig.trWatch ?? '-'} ft/yr, warning ${trig.trWarn ?? '-'} ft/yr, critical ${trig.trCrit ?? '-'} ft/yr (Mann-Kendall p <= ${TREND_P}, allowing for neighbouring readings being alike)`, `water within % of the depth from the bottom: watch ${trig.btWatch ?? '-'}%, warning ${trig.btWarn ?? '-'}%, critical ${trig.btCrit ?? '-'}%`],
    ['# trend', st.trend ? `${NMW.risingRate(st.trend.slope).toFixed(3)} ft/yr (+ = rising) ${st.trend.from}-${st.trend.to}, p = ${st.trend.p.toFixed(4)}` : 'too few readings', LEVEL_WORD[st.trendLevel] || ''],
    ['# bottom', st.bottom != null ? `${st.bottom} ft, ${st.above.toFixed(1)} ft of water above it, ${st.leftPct.toFixed(1)}% of the depth` : 'not known or not a supply well', st.bottomLevel || ''],
    ['# baseline', trig.baseFrom || 'start', trig.baseTo || 'end', trig.dropPumped ? 'pumped readings left out' : 'all readings', BL.seasonal ? 'by time of year (3-month window)' : 'whole record'],
    ['year', 'month', 'depth_to_water_ft_monthly_mean', 'readings', 'typical_p25_ft', 'typical_p75_ft']];
  S.series.forEach(p => { let b = cache.get(p.m); if(!b){ const v = BL.forMonth(p.m); b = v.length >= MIN_BASE ? [pct(v, .25), pct(v, .75)].map(x => +x.toFixed(2)) : ['', '']; cache.set(p.m, b); }
    rows.push([p.y, p.m, +p.v.toFixed(2), p.n, ...b]); });
  (S.extraSeries || []).forEach(({i, series}) => { const x = WL(i); rows.push([], ['# also charted', x.name, x.source, x.id], ['year', 'month', 'depth_to_water_ft_monthly_mean', 'readings']);
    series.forEach(p => rows.push([p.y, p.m, +p.v.toFixed(2), p.n])); });
  downloadCsv(`water_levels_${sys.id}_${String(w.name).replace(/[^\w.-]+/g, '_')}.csv`, rows);
}
// printing: charts drawn at the width of a letter page (half width for the side-by-side pair)
// ---- Summary: the systems listed (statewide by default), grouped, and how their water levels and pumping changed over time ----
// Water levels over time use data/levels-annual.js (one value per well per water year, built by tools/build_levels.py), loaded
// only when this tab opens. Wells are grouped by their total depth, the best stand-in available for which aquifer they draw on:
// a shallow domestic well and a 600 ft supply well near each other can behave quite differently, so they are not averaged together.
const SUM_DEFAULT = {by: 'all', wells: 'near', bounds: '100, 300, 600', from: 2000, to: null, aFrom: null, aTo: null, bFrom: null, bTo: null, unknown: true, spikes: true, each: false, pFrom: 2010, pSame: false, pFull: false};
const SUM_FEW_WELLS = 10;     // years with fewer wells than this are drawn hollow (the line rests on few wells there); none is left out
const SUM_SPIKE_FT = 65;      // a yearly value that differs from both neighbouring years by more than this per year is left out (a switch, on by default)
const DEPTH_RAMP = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
function sumOpt(){
  const o = Object.assign({}, SUM_DEFAULT, store.get('swsSum', {})), last = new Date().getFullYear() - 1;
  if(o.to == null) o.to = last; if(o.bTo == null) o.bTo = last; if(o.bFrom == null) o.bFrom = o.bTo - 4;
  if(o.aTo == null) o.aTo = o.bTo - 10; if(o.aFrom == null) o.aFrom = o.aTo - (o.bTo - o.bFrom);
  return o;
}
function setSumOpt(p){ store.set('swsSum', Object.assign({}, store.get('swsSum', {}), p)); }
function depthBounds(txt){ return [...new Set(String(txt || '').split(/[\s,;]+/).map(Number).filter(v => v > 0 && isFinite(v)))].sort((a, b) => a - b); }
function depthGroups(b){
  const g = b.length ? [] : [{k: 0, label: 'All depths'}];
  if(b.length) for(let k = 0; k <= b.length; k++){ const lo = k ? b[k - 1] : 0, hi = k < b.length ? b[k] : null;
    g.push({k, lo, hi, label: hi == null ? `${fmt(lo)} ft or deeper` : k ? `${fmt(lo)}–${fmt(hi)} ft deep` : `less than ${fmt(hi)} ft deep`}); }
  const dark = document.documentElement.dataset.theme === 'dark', n = g.length;
  // one hue, shallow to deep: light to dark on a light page, dark to light on a dark one (validated as an ordinal ramp)
  g.forEach((x, j) => { const t = n === 1 ? 1 : j / (n - 1); x.col = DEPTH_RAMP[Math.round(dark ? 10 - t * 10 : 3 + t * 9)]; });
  g.push({k: 'u', label: 'depth unknown', col: cssv('--muted') || '#8a9285'});
  return g;
}
const depthKey = (d, b) => !(d > 0) ? 'u' : (b.length ? b.filter(x => d >= x).length : 0);
// a system's typical supply-well depth: the median of its groundwater sources' total depths (OSE record, else NMED)
function sysDepth(s){ const d = s.wells.filter(w => w.water !== 'SW').map(w => (w._ose && w._ose.depth) || w.depth).filter(v => v > 0); return d.length ? median(d) : null; }
function sumGroupOf(by, b){
  const DG = depthGroups(b), h8 = s => s.huc10 ? s.huc10.slice(0, 8) : null;
  return {
    all: s => ['all', S.sel && S.byId.get(S.sel) ? S.byId.get(S.sel).name : 'All systems listed'],
    county: s => s.fips ? [s.fips, countyName(s.fips)] : ['~', 'No county'],
    huc8: s => h8(s) ? [h8(s), (huc8Names[h8(s)] || 'HUC-8') + ' · ' + h8(s)] : ['~', 'No HUC-8'],
    office: s => s.office ? [s.office, 'NMED ' + s.office] : ['~', 'No office'],
    size: s => [String(['very small', 'small', 'medium', 'large', 'very large'].indexOf(s.size) + 10), s.size],
    type: s => [s.type, TYPE_NAMES[s.type] || s.type],
    depth: s => { const k = depthKey(sysDepth(s), b), g = DG.find(x => x.k === k); return [k === 'u' ? '~' : String(k), g.label]; }
  }[by] || (s => ['all', 'All systems listed']);
}
const SUM_BY = [['all', 'Everything listed'], ['county', 'County'], ['huc8', 'HUC-8 subbasin'], ['office', 'NMED office'], ['size', 'Size'], ['type', 'Type'], ['depth', 'Supply-well depth']];
function groupRows(rows, by, b){
  const key = sumGroupOf(by, b), m = new Map();
  rows.forEach(s => { const [k, label] = key(s); if(!m.has(k)) m.set(k, {k, label, rows: []}); m.get(k).rows.push(s); });
  return [...m.values()].sort((x, y) => by === 'size' || by === 'depth' ? (x.k < y.k ? -1 : 1) : (x.k === '~') - (y.k === '~') || y.rows.length - x.rows.length || x.label.localeCompare(y.label));
}
// the yearly water levels file, loaded once
function levelsData(){
  if(!S.levelsP){
    S.levelsP = new Promise((res, rej) => {
      const have = (window.SWS_DATA || {}).levels; if(have) return res(have);
      const meta = document.querySelector('meta[name="sws-levels"]'), sc = document.createElement('script');
      sc.src = meta ? meta.content : 'data/levels-annual.js';
      sc.onload = () => { const L = (window.SWS_DATA || {}).levels; L ? res(L) : rej(new Error('data/levels-annual.js is empty')); };
      sc.onerror = () => rej(new Error('data/levels-annual.js is missing: run python tools/build_levels.py'));
      document.head.appendChild(sc);
    }).then(L => { if(L.wl_gen !== D.gen || L.wl_n !== S.wl.length) throw new Error(`data/levels-annual.js was built for another water-systems.js (${L.wl_gen || '?'} against ${D.gen}): run python tools/build_levels.py`); return L; });
    S.levelsP.catch(() => { S.levelsP = null; });
  }
  return S.levelsP;
}
// the wells behind the water-level summary: the supply wells of the systems listed, and (if chosen) the nearby wells within the
// monitoring distance; each once, with the systems it belongs to
function sumWells(rows, o){
  const radM = S.f.radius * 1609.344, m = new Map(), add = (i, own, depth, s) => { let e = m.get(i);
    if(!e){ e = {i, own: false, depth: S.wl[i][5] > 0 ? S.wl[i][5] : null, sys: []}; m.set(i, e); }
    if(own) e.own = true; if(!e.depth && depth > 0) e.depth = depth; if(!e.sys.includes(s.name)) e.sys.push(s.name); };
  rows.forEach(s => {
    s.own.forEach(x => { const w = s.wells[x[3]]; add(x[0], true, w && ((w._ose && w._ose.depth) || w.depth), s); });
    if(o.wells === 'near') s._near.forEach(x => { if(x[1] <= radM) add(x[0], false, null, s); });
  });
  return [...m.values()];
}
// one well's yearly values in [from, to], without spikes (a value far from both neighbouring years)
function wellYears(L, i, from, to, keepSpikes){
  const w = L.wells[i], out = new Map(); if(!w) return out;
  const y0 = w[0], val = y => (y >= y0 && y - y0 + 1 < w.length) ? w[y - y0 + 1] : null;
  for(let y = Math.max(from, y0); y <= Math.min(to, y0 + w.length - 2); y++){
    const v = val(y); if(v == null) continue;
    let p = null, q = null; for(let k = y - 1; k >= y0 && k >= y - 5; k--){ const x = val(k); if(x != null){ p = [k, x]; break; } }
    for(let k = y + 1; k <= y + 5; k++){ const x = val(k); if(x != null){ q = [k, x]; break; } }
    const far = n => n && Math.abs(v - n[1]) / Math.abs(y - n[0]) > SUM_SPIKE_FT;
    if(!keepSpikes && (p || q) && (!p || far(p)) && (!q || far(q))) continue;
    out.set(y, v);
  }
  return out;
}
// The composite for a group of wells: a two-way robust fit, depth(well, year) = a(well) + b(year) (the "matched wells" method,
// NMW.matchedWells in nm-water-methods.js, shared with Hydrograph and Drought: Huber-weighted least squares, not median polish,
// which is biased on unbalanced networks). a is each well's own typical depth, so deep and shallow wells, and wells measured in
// different years, are put on one footing; b is the change common to the group. Only wells and years tied to the best-measured
// year through shared wells are used. Returns b relative to the first year shown, with the wells behind each year.
function composite(series, from, to){
  const src = [], W = [];
  series.forEach(m => { const c = new Map(); m.forEach((v, y) => { if(y >= from && y <= to) c.set(y, v); }); if(c.size >= 2){ src.push(m); W.push(c); } });
  if(!W.length) return null;   // a well with one year shows no change
  const F = NMW.matchedWells(W);
  const pts = []; F.years.forEach((y, k) => { if(F.b[k] != null && F.n[k] >= 1) pts.push({y, v: +F.b[k].toFixed(2), n: F.n[k]}); });
  if(pts.length < 2) return null;
  // b starts at 0 in the first year shown; a is each well's level on the same scale
  return {pts, wells: F.use.length, own: new Map(F.use.map(j => [src[j], F.a[j]]))};   // own: each well's level on the line's scale
}
// each well's change between two periods: the median of its yearly values in each, and the rate between the middles of the years used
function periodChange(L, wells, o){
  return wells.map(e => {
    const A = wellYears(L, e.i, o.aFrom, o.aTo, !o.spikes), B = wellYears(L, e.i, o.bFrom, o.bTo, !o.spikes); if(!A.size || !B.size) return null;
    const tA = [...A.keys()].reduce((t, y) => t + y, 0) / A.size, tB = [...B.keys()].reduce((t, y) => t + y, 0) / B.size;
    const a = median([...A.values()]), b = median([...B.values()]);
    return Object.assign({}, e, {a, b, chg: b - a, rate: (b - a) / (tB - tA), nA: A.size, nB: B.size});
  }).filter(Boolean);
}
// metered pumping in a set of years, on the meters that reported in every one of them (so meters added or dropped don't read as a change)
function pumpIn(sys, years){
  if(years.some(y => y === S.partialYr)) return null;
  const pods = sysPods(sys).filter(o => o && o.pump).map(o => new Map(pumpRows(o).map(r => [r.y, r.cln != null ? r.cln : r.rep])))
    .filter(m => years.every(y => m.get(y) != null));
  if(!pods.length) return null;
  return years.map(y => pods.reduce((t, m) => t + m.get(y), 0));
}
const yrRange = (a, b) => Array.from({length: Math.max(0, b - a + 1)}, (_, i) => a + i);
const pctTxt = (n, d) => d ? Math.round(100 * n / d) + '%' : '–';

function renderSummary(){
  const el = $('pane-summary'); if(!el || el.hidden) return;
  S.sumRowsKey = sumRowsKey();
  const rows = listRows(), one = S.sel && S.byId.get(S.sel), o = sumOpt(), b = depthBounds(o.bounds), cy = new Date().getFullYear();
  ['sum-lv-canvas', 'sum-rate-canvas', 'sum-pump-canvas'].forEach(id => { const c = Chart.getChart(id); if(c) c.destroy(); });
  const al = S.f.areas, scope = `${esc({small: 'Small community systems', all: 'All public water systems', tm: 'Thornburg Monitoring'}[S.f.kind])} · ${al.length ? esc(areasName(al)) : 'all of New Mexico'}${filtCount() ? ` · ${filtCount()} filter${filtCount() === 1 ? '' : 's'}` : ''}`;
  if(!rows.length){ el.innerHTML = `<div class="empty"><b>No systems are listed.</b> ${scope}. Change the area or filters in the left panel.</div>`; return; }
  const yrIn = (id, v, t) => `<input type="number" class="yr" id="${id}" min="1900" max="${cy}" step="1" value="${v}" title="${t}" aria-label="${t}">`;
  el.innerHTML = `<h2 class="sr-only">Summary of the systems listed</h2>
  <div class="find">${one ? `Summarizing the selected system only, <b>${esc(one.name)}</b>: its supply wells and the wells within ${S.f.radius} mi. <button type="button" class="btn small sel-clear" data-unsel="1" title="Close this system and summarize every system listed">✕ Clear selection: summarize all ${S.rows.length.toLocaleString()} systems listed</button>`
    : `Summarizing the <b>${rows.length.toLocaleString()}</b> system${rows.length === 1 ? '' : 's'} listed (${scope}). The left panel chooses them; <b>Reset area &amp; filters</b> there goes back to all of New Mexico.`}</div>
  <div class="card" id="sum-now">
    <h3>The systems now<span class="spacer"></span><button class="btn mini noprint" id="sum-now-csv">Table (CSV)</button></h3>
    <div class="tools noprint"><label>Group by <select id="sum-by">${SUM_BY.map(([k, t]) => `<option value="${k}" ${o.by === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><span class="spacer"></span><span id="sum-lvl-note" class="hint"></span></div>
    <div class="scroll-x" tabindex="0" role="region" aria-label="The systems now (table, scrolls sideways)" id="sum-now-t"></div>
    <details class="how noprint"><summary>How to read this</summary>
      <ul><li><b>Monitoring</b> and <b>Level now</b> are as in the Systems list (Level now is worked out live, a few systems at a time, so its counts fill in).</li>
      <li><b>In drought</b>: systems in D1 (moderate drought) or worse on this week's Drought Monitor.</li>
      <li><b>Metered</b>: systems with metered pumping on any matched OSE record; <b>latest AF</b> adds each one's latest complete year (so the years can differ); ⚠ under it counts the systems with a pumping check to look at.</li>
      <li><b>Supply-well depth</b> groups systems by the median total depth of their groundwater sources (OSE record, else NMED), with the depth groups set below.</li></ul>
    </details>
  </div>
  <div class="card" id="sum-lv">
    <h3>Water levels over time, by well depth<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="sum-lv-canvas" title="Save the chart">PNG</button> <button class="btn mini" id="sum-lv-csv">Yearly figures (CSV)</button></span></h3>
    <div class="tools noprint">
      <label>Wells <select id="sum-wells"><option value="own" ${o.wells === 'own' ? 'selected' : ''}>supply wells only</option><option value="near" ${o.wells === 'near' ? 'selected' : ''}>supply and nearby wells (within ${S.f.radius} mi)</option></select></label>
      <label title="Total well depths (ft) that split the groups, as many as you like; leave blank for one group">Depth groups at <input type="text" id="sum-bounds" class="bounds" value="${esc(o.bounds)}"> ft</label>
      <label>From ${yrIn('sum-from', o.from, 'First year')}</label><label>to ${yrIn('sum-to', o.to, 'Last year')}</label>
      <label><input type="checkbox" id="sum-unknown" ${o.unknown ? 'checked' : ''}> wells of unknown depth</label>
      <label title="Draw every well's own yearly values as thin lines, on the same scale as the group lines"><input type="checkbox" id="sum-each" ${o.each ? 'checked' : ''}> each well</label>
      <label title="A yearly value that differs from both neighbouring years by more than ${SUM_SPIKE_FT} ft a year is usually a mistyped or pumped reading"><input type="checkbox" id="sum-spikes" ${o.spikes ? 'checked' : ''}> leave out jumps over ${SUM_SPIKE_FT} ft/yr</label>
    </div>
    <div class="find" id="sum-lv-find">Loading the yearly water levels…</div>
    <div class="chartbox"><canvas id="sum-lv-canvas" role="img" aria-label="Water-level change over time by well-depth group"></canvas></div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <ul><li>Each line is the change in depth to water common to the wells in one depth group, in feet since the first year shown; <b>down means the water is deeper</b> (falling). The grey dashed line is all the wells together.</li>
      <li><b>Why group by depth:</b> total depth is the best available stand-in for the aquifer a well draws on. Shallow wells (often domestic, in alluvium or perched water) and deep supply wells near each other can move quite differently, so they are not averaged together.</li>
      <li><b>How:</b> one value per well per water year (October–September, named by the year it ends in): the median of the year's monthly means, without readings qualified as pumping or affected, readings far from the well's own neighbouring readings, and readings more than 25 ft below its usual winter level. Each group is fitted as <i>depth(well, year) = well's own level + year's change</i> by Huber-weighted least squares, the "matched wells" method shared with Hydrograph and Drought vs Groundwater: each well's own level cancels out, so wells measured in different years and at different depths can be combined, and no single well can pull the line far. A yearly value differing from both neighbouring years by more than ${SUM_SPIKE_FT} ft a year is left out while <i>leave out jumps</i> is ticked. <b>Each well</b> draws every well's own yearly values as thin lines (its depth less its own level, on the group line's scale), so what is there always shows, also when no group line can be drawn. Every well with two or more years in the period is used (one year shows no change), and every year with a well is drawn; hover for the number of wells behind each year. Hollow points: fewer than ${SUM_FEW_WELLS} wells, so read them with care.</li>
      <li><b>Limits:</b> the wells measured change from year to year, and yearly values depend on the season they were taken in. The line is the typical change, not any one system's. Depth is from the water-level well's record, else the supply well's OSE or NMED record.</li>
      <li>The yearly values are stored with the tool (<code>data/levels-annual.js</code>), built ${esc(((window.SWS_DATA || {}).levels || {}).gen || 'with the data')}; the system pages read the latest readings live.</li></ul>
    </details>
  </div>
  <div class="card" id="sum-cmp">
    <h3>Compare two periods<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="sum-rate-canvas" title="Save the chart">PNG</button> <button class="btn mini" id="sum-cmp-csv">Each well (CSV)</button> <button class="btn mini" id="sum-pcmp-csv">Each system's pumping (CSV)</button></span></h3>
    <div class="tools noprint"><label>Earlier ${yrIn('sum-af', o.aFrom, 'Earlier period, first year')}–${yrIn('sum-at', o.aTo, 'Earlier period, last year')}</label><label>Later ${yrIn('sum-bf', o.bFrom, 'Later period, first year')}–${yrIn('sum-bt', o.bTo, 'Later period, last year')}</label></div>
    <div class="subh">Water levels: each well's change between the periods, by well depth</div>
    <div class="scroll-x" tabindex="0" role="region" aria-label="Water levels between the two periods (table, scrolls sideways)" id="sum-cmp-t"><p class="hint">Loading…</p></div>
    <div class="chartbox short"><canvas id="sum-rate-canvas" role="img" aria-label="Each well's rate of change between the periods, by depth group"></canvas></div>
    <div class="subh">Metered pumping: the same periods</div>
    <div class="tools noprint"><label title="Compare only the systems whose every meter reported in every year of both periods (stricter, but leaves many systems out)"><input type="checkbox" id="sum-pfull" ${o.pFull ? 'checked' : ''}> only complete records</label></div>
    <div class="scroll-x" tabindex="0" role="region" aria-label="Metered pumping between the two periods (table, scrolls sideways)" id="sum-pcmp-t"></div>
    <details class="how noprint"><summary>How to read this, how it's made, and its limits</summary>
      <ul><li>For each well with a yearly value in both periods: the median in each, the change (ft) and the rate between the middles of the years used (ft/yr), both with + = water level rising. The bands use the starting trigger rates (falling faster than ${trigBase().trWatch} ft/yr: watch; faster than ${trigBase().trWarn} ft/yr: warning; faster than ${trigBase().trCrit} ft/yr: critical); this is a comparison of the periods, not each well's status, which has its own Mann-Kendall test on its System page.</li>
      <li>In the chart each dot is a well (spread sideways only to be seen); <b>down is falling</b> (negative rates); rates beyond ±10 ft/yr are drawn at the edge as triangles.</li>
      <li>Pumping counts a system only when its meters reported in every year of both periods (only those meters count, as for the pumping change in the list), and the partial year is left out; unusual years count and are listed in the CSV's notes. It is the mean yearly total in each period. The grouping is the one chosen for <i>The systems now</i>.</li></ul>
    </details>
  </div>
  <div class="card" id="sum-pstate">
    <h3>Pumping compared with the state<span class="spacer"></span><button class="btn mini noprint" id="sum-pstate-csv">Table (CSV)</button></h3>
    <div class="scroll-x" tabindex="0" role="region" aria-label="Pumping compared with the state (table, scrolls sideways)" id="sum-pstate-t"></div>
    <details class="how noprint"><summary>How to read this</summary>
      <ul><li>The metered systems listed, grouped as in <i>The systems now</i>, against all metered small and very small community systems in New Mexico (the last row, whatever is chosen in the left panel). Each cell is the median, with the middle half of the systems and how many have the figure below it.</li>
      <li><b>Gallons per person per day:</b> the latest complete metered year over NMED's population. <b>Change:</b> the latest three years against the three before, as in the list. <b>Latest year:</b> acre-feet; it grows with the system's size.</li>
      <li>Every figure counts; figures under ${fmt(PUMP_CHECK.lowGpcd)} or over ${fmt(PUMP_CHECK.highGpcd)} gallons per person per day are flagged on each system's Pumping tab, not left out. Medians and middle halves keep a few such values from pulling the figures. Each system's Pumping tab shows where it falls.</li></ul>
    </details>
  </div>
  <div class="card" id="sum-pump">
    <h3>Metered pumping by year<span class="spacer"></span><span class="noprint"><button class="btn mini" data-png="sum-pump-canvas" title="Save the chart">PNG</button> <button class="btn mini" id="sum-pump-csv">Yearly figures (CSV)</button></span></h3>
    <div class="tools noprint"><label>From ${yrIn('sum-pf', o.pFrom, 'First OSE year')}</label><label title="Count only the systems with a figure in every year shown, so the total is not changed by systems starting or stopping reporting"><input type="checkbox" id="sum-psame" ${o.pSame ? 'checked' : ''}> only systems reporting every year</label></div>
    <div class="find" id="sum-pump-find"></div>
    <div class="chartbox short"><canvas id="sum-pump-canvas" role="img" aria-label="Metered pumping by year"></canvas></div>
    <details class="how noprint"><summary>How to read this</summary>
      <ul><li>Cleaned diversion-meter totals (acre-feet, OSE accounting years) of the systems listed, stacked by the grouping chosen for <i>The systems now</i> when it has eight groups or fewer. Hover for the number of systems reporting each year.</li>
      <li>A total can rise only because more systems or meters started reporting; <b>only systems reporting every year</b> keeps the same systems throughout. Only matched OSE records count, so most systems pump more than shown.</li></ul>
    </details>
  </div>`;
  renderSumNow(); renderSumPump(); renderSumPumpCmp(); renderSumPState();
  $('sum-pstate-csv').addEventListener('click', () => downloadCsv('pumping_compared_with_state_' + today + '.csv', S.sumPStateCsv || []));
  const lvl = () => levelsData().then(L => { if($('pane-summary').hidden) return; renderSumLevels(L); }, err => {
    const msg = `<b>No yearly water levels:</b> ${esc(err.message || err)}`; if($('sum-lv-find')) $('sum-lv-find').innerHTML = msg; if($('sum-cmp-t')) $('sum-cmp-t').innerHTML = '<p class="hint">' + msg + '</p>'; });
  lvl();
  // controls
  const num = (id, k, min) => $(id).addEventListener('change', e => { const v = Math.round(+e.target.value); if(!(v >= (min || 1900) && v <= cy)){ e.target.value = sumOpt()[k]; toast('Enter a year from ' + (min || 1900) + ' to ' + cy); return; } setSumOpt({[k]: v}); renderSummary(); });
  $('sum-by').addEventListener('change', e => { setSumOpt({by: e.target.value}); renderSumNow(); renderSumPump(); renderSumPumpCmp(); renderSumPState(); });
  $('sum-wells').addEventListener('change', e => { setSumOpt({wells: e.target.value}); renderSummary(); });
  $('sum-bounds').addEventListener('change', e => { const v = depthBounds(e.target.value).join(', '); setSumOpt({bounds: v}); renderSummary(); });
  $('sum-unknown').addEventListener('change', e => { setSumOpt({unknown: e.target.checked}); renderSummary(); });
  $('sum-each').addEventListener('change', e => { setSumOpt({each: e.target.checked}); renderSummary(); });
  $('sum-spikes').addEventListener('change', e => { setSumOpt({spikes: e.target.checked}); renderSummary(); });
  $('sum-psame').addEventListener('change', e => { setSumOpt({pSame: e.target.checked}); renderSumPump(); });
  $('sum-pfull').addEventListener('change', e => { setSumOpt({pFull: e.target.checked}); renderSumPumpCmp(); });
  num('sum-from', 'from'); num('sum-to', 'to'); num('sum-af', 'aFrom'); num('sum-at', 'aTo'); num('sum-bf', 'bFrom'); num('sum-bt', 'bTo'); num('sum-pf', 'pFrom');
  el.querySelectorAll('[data-png]').forEach(x => x.addEventListener('click', () => savePng(x.dataset.png, null)));
  $('sum-now-csv').addEventListener('click', () => downloadCsv('systems_summary_' + today + '.csv', S.sumNowCsv || []));
  $('sum-lv-csv').addEventListener('click', () => downloadCsv('water_level_change_by_depth_' + today + '.csv', S.sumLvCsv || []));
  $('sum-cmp-csv').addEventListener('click', () => downloadCsv('water_level_period_change_' + today + '.csv', S.sumCmpCsv || []));
  $('sum-pcmp-csv').addEventListener('click', () => downloadCsv('pumping_period_change_' + today + '.csv', S.sumPCmpCsv || []));
  $('sum-pump-csv').addEventListener('click', () => downloadCsv('metered_pumping_by_year_' + today + '.csv', S.sumPumpCsv || []));
}
function filtCount(){ const f = S.f; return [f.mdw, f.size, f.type, f.office, f.pump, f.cand, (f.q || '').trim(), f.monOff.length, f.dmOff.length, f.lvlOff.length].filter(Boolean).length; }

// card 1: the systems now, by group (re-drawn as Level now fills in)
function renderSumNow(){
  const box = $('sum-now-t'); if(!box) return;
  const o = sumOpt(), b = depthBounds(o.bounds), G = groupRows(listRows(), o.by, b);
  const lv = s => { const r = S.lvl.get(s.id); return !r || r.level === 'pending' ? 'pend' : lvlKey(s); };
  const fig = rs => { const c = {n: rs.length, pop: 0, own: 0, near: 0, gap: 0, critical: 0, warning: 0, watch: 0, notsig: 0, normal: 0, old: 0, nostatus: 0, pend: 0, dm: 0, dmKnown: 0, met: 0, af: 0, flag: 0};
    rs.forEach(s => { c.pop += s.pop; c[s._mon]++; c[lv(s)]++; if(s._dm != null){ c.dmKnown++; if(s._dm >= 1) c.dm++; } if(s._pumpYrs.size){ c.met++; c.af += s._pumpAf || 0; if(s._pumpFlags.length) c.flag++; } }); return c; };
  const rowsF = G.map(g => Object.assign({label: g.label}, fig(g.rows))), tot = Object.assign({label: 'All'}, fig(listRows()));
  const chip = (k, v) => v ? `<span class="lv ${k}" title="${LEVEL_WORD[k]}">${v}</span>` : '';
  const tr = (r, cls) => `<tr class="${cls || ''}"><td class="nm">${esc(r.label)}</td><td>${fmt(r.n)}<small class="blk">${fmt(r.pop)} people</small></td>
    <td>${fmt(r.own)}</td><td>${fmt(r.near)}</td><td>${fmt(r.gap)}</td>
    <td class="lvls" title="${esc(`critical ${r.critical}, warning ${r.warning}, watch ${r.watch}, not significant ${r.notsig}, normal ${r.normal}, old (latest reading more than two years ago) ${r.old}, no status (no chart well or too few readings) ${r.nostatus}` + (r.pend ? `, not checked yet ${r.pend}` : ''))}">${chip('critical', r.critical)}${chip('warning', r.warning)}${chip('watch', r.watch)}${chip('notsig', r.notsig)}${chip('normal', r.normal)}${r.old ? `<span class="lv old">old ${r.old}</span>` : ''}${!r.critical && !r.warning && !r.watch && !r.notsig && !r.normal && !r.old ? '<small>–</small>' : ''}</td>
    <td>${r.dmKnown ? fmt(r.dm) : '–'}</td><td>${fmt(r.met)}${r.flag ? `<small class="blk"><span class="pflag" title="systems with a pumping check to look at">⚠ ${r.flag}</span></small>` : ''}</td><td>${r.met ? fmt(r.af, r.af < 100 ? 1 : 0) : '–'}</td></tr>`;
  box.innerHTML = `<table class="sumt"><thead><tr><th rowspan="2">${esc((SUM_BY.find(x => x[0] === o.by) || [])[1] || '')}</th><th rowspan="2">Systems</th><th colspan="3" class="grp">Monitoring</th><th rowspan="2">Level now</th><th rowspan="2" title="Systems in D1 (moderate drought) or worse on this week's Drought Monitor">D1+ now</th><th colspan="2" class="grp">Pumping</th></tr>
    <tr><th title="A supply well measured in or after the chosen year">supply</th><th title="Only a nearby well measured in or after the chosen year">nearby</th><th>none</th><th title="Systems with metered pumping (⚠ with a pumping check to look at)">metered</th><th title="Sum of each system's latest complete metered year">latest AF</th></tr></thead>
    <tbody>${rowsF.map(r => tr(r)).join('')}${G.length > 1 ? tr(tot, 'tot') : ''}</tbody></table>`;
  const pend = tot.pend; $('sum-lvl-note').textContent = pend ? `Level now: ${tot.n - pend} of ${tot.n} checked…` : `Level now: ${tot.nostatus} with no status (hover a cell for every count)`;
  S.sumNowCsv = [['group', 'systems', 'people', 'monitoring_supply_well', 'monitoring_nearby_only', 'monitoring_none', 'level_critical', 'level_warning', 'level_watch', 'level_not_significant', 'level_normal', 'level_old', 'level_no_status', 'level_not_checked_yet', 'in_drought_D1_plus', 'metered_systems', 'latest_metered_af', 'pumping_checks'],
    ...[...rowsF, ...(G.length > 1 ? [tot] : [])].map(r => [r.label, r.n, r.pop, r.own, r.near, r.gap, r.critical, r.warning, r.watch, r.notsig, r.normal, r.old, r.nostatus, r.pend, r.dmKnown ? r.dm : '', r.met, +r.af.toFixed(2), r.flag])];
}

// card 2 and 3: water levels by depth group (cached: the fit takes a moment for thousands of wells)
function renderSumLevels(L){
  const o = sumOpt(), b = depthBounds(o.bounds), groups = depthGroups(b).filter(g => g.k !== 'u' || o.unknown);
  const key = JSON.stringify([o.wells, o.bounds, o.from, o.to, o.unknown, o.spikes, S.f.radius, document.documentElement.dataset.theme, listRows().map(s => s.id).join()]);
  if(!S.sumLv || S.sumLv.key !== key){
    const wells = sumWells(listRows(), o).map(e => Object.assign(e, {g: depthKey(e.depth, b), yrs: wellYears(L, e.i, o.from, o.to, !o.spikes)}));
    const res = groups.map(g => { const ws = wells.filter(e => e.g === g.k); return Object.assign({}, g, {wells: ws.length, ws, fit: composite(ws.map(e => e.yrs), o.from, o.to)}); });
    const use = wells.filter(e => groups.some(g => g.k === e.g)), all = groups.length > 1 ? composite(use.map(e => e.yrs), o.from, o.to) : null;
    S.sumLv = {key, wells, res, all};
  }
  const {wells, res, all} = S.sumLv, muted = cssv('--muted'), ink = cssv('--ink-2');
  const shown = res.filter(r => r.fit), withData = wells.filter(e => e.yrs.size).length, each = o.each || !shown.length;
  $('sum-lv-find').innerHTML = !shown.length ? (withData ? `<b>No group line:</b> none of the ${fmt(withData)} wells with yearly water levels in ${o.from}–${o.to} has two or more years, so there is no change to draw; each well's values are shown as they are.` : `<b>No yearly water levels</b> in ${o.from}–${o.to} at any of the ${fmt(wells.length)} wells. Widen the area, add nearby wells or change the years.`)
    : `<b>${fmt(shown.reduce((t, r) => t + r.fit.wells, 0))}</b> of ${fmt(wells.length)} wells used (${o.wells === 'own' ? 'supply wells' : 'supply and nearby wells'} of the systems listed). Change from the first year shown to the last: ` +
      shown.map(r => { const p = r.fit.pts, last = p[p.length - 1]; return `<span class="sw" style="background:${r.col}"></span>${esc(r.label)} <b>${last.v > 0 ? last.v.toFixed(1) + ' ft deeper' : last.v < 0 ? (-last.v).toFixed(1) + ' ft shallower' : 'no change'}</b> since ${p[0].y} (${r.fit.wells} well${r.fit.wells === 1 ? '' : 's'})`; }).join(' · ');
  const ds = shown.map(r => ({label: `${r.label} (${r.fit.wells} wells)`, data: r.fit.pts.map(p => ({x: p.y, y: p.v, n: p.n})), borderColor: r.col, backgroundColor: r.col, borderWidth: 2, tension: 0,
    pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: r.fit.pts.map(p => p.n < SUM_FEW_WELLS ? cssv('--surface-1') : r.col), pointBorderColor: r.col}));
  // each well's own values: its yearly depth less its own level from the fit (else its median), one thin line per well, per group
  if(each) res.filter(r => r.ws.length).forEach(r => { const pts = [];
    r.ws.filter(e => e.yrs.size).forEach(e => { const lvl = r.fit && r.fit.own.has(e.yrs) ? r.fit.own.get(e.yrs) : median([...e.yrs.values()]), w = WL(e.i);
      e.yrs.forEach((v, y) => pts.push({x: y, y: +(v - lvl).toFixed(2), w: w.name, d: v})); pts.push({x: o.to, y: null}); });
    if(pts.length) ds.push({label: `_wells ${r.label}`, data: pts, borderColor: hexA(r.col, .45) || r.col, backgroundColor: hexA(r.col, .6) || r.col, borderWidth: 1, pointRadius: 2, pointHoverRadius: 4, spanGaps: false, tension: 0, order: 5}); });
  if(all && shown.length > 1) ds.push({label: `All wells (${all.wells})`, data: all.pts.map(p => ({x: p.y, y: p.v, n: p.n})), borderColor: ink, backgroundColor: ink, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 4});
  if(ds.length) new Chart($('sum-lv-canvas').getContext('2d'), {type: 'line', data: {datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false, interaction: {mode: 'nearest', axis: 'x', intersect: false},
    plugins: {legend: {labels: {color: ink, boxWidth: 12, filter: it => !it.text.startsWith('_')}}, tooltip: {filter: it => it.raw && it.raw.y != null, callbacks: {title: it => it.length ? String(it[0].raw.x) : '', label: c => c.raw.w ? `${c.raw.w}: ${fmt(c.raw.d, 1)} ft below land surface (${c.raw.y > 0 ? '+' : ''}${c.raw.y.toFixed(1)} ft against its own level)` : `${c.dataset.label.replace(/ \(\d+ wells\)$/, '')}: ${c.raw.y > 0 ? '+' : ''}${c.raw.y.toFixed(1)} ft (${c.raw.n} wells)`}}},
    scales: {x: {type: 'linear', min: o.from, max: o.to, ticks: {color: muted, precision: 0, callback: v => String(v)}, grid: {display: false}},
      y: {reverse: true, ticks: {color: muted}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: 'Change in depth to water (ft, down = deeper)', color: muted}}}}});
  S.sumLvCsv = [['depth_group', 'year', 'change_in_depth_to_water_ft', 'wells', 'well', 'depth_to_water_ft'], ...shown.flatMap(r => r.fit.pts.map(p => [r.label, p.y, p.v, p.n, '', ''])), ...(all && shown.length > 1 ? all.pts.map(p => ['all wells', p.y, p.v, p.n, '', '']) : []),
    ...res.flatMap(r => r.ws.flatMap(e => [...e.yrs].map(([y, v]) => [r.label, y, '', '', WL(e.i).name + ' (' + WL(e.i).source + ')', v])))];   // every well's yearly values too
  renderSumCmp(L);
}
function renderSumCmp(L){
  const o = sumOpt(), b = depthBounds(o.bounds), groups = depthGroups(b).filter(g => g.k !== 'u' || o.unknown), box = $('sum-cmp-t'); if(!box) return;
  if(!(o.aTo >= o.aFrom && o.bTo >= o.bFrom && o.bFrom > o.aTo)){ box.innerHTML = '<p class="hint">The earlier period has to end before the later one starts.</p>'; return; }
  const ch = periodChange(L, S.sumLv.wells.filter(e => groups.some(g => g.k === e.g)), o), TB = trigBase(), W = TB.trWatch, Wn = TB.trWarn, E = TB.trCrit;
  const stat = (rs, label, col) => { const r = rs.map(x => x.rate); return {label, col, n: rs.length, chg: median(rs.map(x => x.chg)), rate: median(r), up: r.filter(v => v < 0).length, slow: r.filter(v => v >= 0 && v <= W).length, watch: r.filter(v => v > W && v <= Wn).length, warn: r.filter(v => v > Wn && v <= E).length, crit: r.filter(v => v > E).length}; };
  const T = groups.map(g => stat(ch.filter(x => x.g === g.k), g.label, g.col)).filter(t => t.n); if(T.length > 1) T.push(stat(ch, 'All', null));
  const sg = v => !isFinite(v) ? '–' : Math.abs(v) < 0.005 ? '0' : (v > 0 ? '+' : '') + fmt(v, Math.abs(v) < 10 ? 2 : 1);
  box.innerHTML = !ch.length ? `<p class="hint">No well has a yearly value in both ${o.aFrom}–${o.aTo} and ${o.bFrom}–${o.bTo}.</p>` : `<table class="sumt"><thead><tr><th>Well depth</th><th>Wells</th><th title="Median of each well's water-level change, + = rising">Median change, ft (+ = rising)</th><th title="+ = rising, - = falling">Median rate, ft/yr (+ = rising)</th><th>Rising</th><th>Falling up to ${W} ft/yr</th><th>Falling ${W}–${Wn} ft/yr (watch)</th><th>Falling ${Wn}–${E} ft/yr (warning)</th><th>Falling over ${E} ft/yr (critical)</th></tr></thead>
    <tbody>${T.map(t => `<tr class="${t.col ? '' : 'tot'}"><td class="nm">${t.col ? `<span class="sw" style="background:${t.col}"></span>` : ''}${esc(t.label)}</td><td>${fmt(t.n)}</td><td>${sg(NMW.risingRate(t.chg))}</td><td>${sg(NMW.risingRate(t.rate))}</td><td>${pctTxt(t.up, t.n)}</td><td>${pctTxt(t.slow, t.n)}</td><td>${t.watch ? `<span class="lv watch">${pctTxt(t.watch, t.n)}</span>` : '0%'}</td><td>${t.warn ? `<span class="lv warning">${pctTxt(t.warn, t.n)}</span>` : '0%'}</td><td>${t.crit ? `<span class="lv critical">${pctTxt(t.crit, t.n)}</span>` : '0%'}</td></tr>`).join('')}</tbody></table>
    <p class="hint">Changes are ${o.bFrom}–${o.bTo} against ${o.aFrom}–${o.aTo}; + means the water level rose, − that it fell (deeper water).</p>`;
  // rates by depth group: a strip of dots per group
  const gs = T.filter(t => t.col), muted = cssv('--muted'), ink = cssv('--ink-2'), R = rng(20261129), CL = 10;
  if(ch.length){
    const ds = gs.map((t, j) => { const g = groups.find(x => x.label === t.label), pts = ch.filter(x => x.g === g.k);
      return {type: 'scatter', label: t.label, data: pts.map(x => ({x: j + (R() - .5) * .55, y: Math.max(-CL, Math.min(CL, NMW.risingRate(x.rate))), r: x})), backgroundColor: hexA(t.col, .75) || t.col, borderColor: cssv('--surface-1'), borderWidth: 1,
        pointRadius: 4, pointHoverRadius: 6, pointStyle: pts.map(x => Math.abs(x.rate) > CL ? 'triangle' : 'circle')}; });
    const line = (v, lab, col) => ({type: 'line', label: lab, data: [{x: -.5, y: v}, {x: gs.length - .5, y: v}], borderColor: col, borderDash: [4, 3], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0});
    ds.push(line(-W, `watch: falling ${W} ft/yr`, cssv('--watch')), line(-Wn, `warning: falling ${Wn} ft/yr`, cssv('--warn')), line(-E, `critical: falling ${E} ft/yr`, cssv('--crit')), line(0, 'no change', muted));
    new Chart($('sum-rate-canvas').getContext('2d'), {data: {datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {legend: {labels: {color: ink, boxWidth: 10, filter: i => !/^no change/.test(i.text)}}, tooltip: {filter: i => i.raw && i.raw.r, callbacks: {title: () => '', label: c => { const x = c.raw.r, w = WL(x.i);
        return [`${w.name} (${w.source})${x.depth ? ', ' + fmt(x.depth) + ' ft deep' : ''}`, `${x.rate > 0 ? 'falling ' : 'rising '}${fmt(Math.abs(x.rate), 2)} ft/yr: ${fmt(x.a, 1)} → ${fmt(x.b, 1)} ft`, x.sys.join(', ')]; }}}},
      scales: {x: {type: 'linear', min: -.5, max: gs.length - .5, afterBuildTicks: ax => { ax.ticks = gs.map((_, j) => ({value: j})); }, ticks: {color: muted, autoSkip: false, maxRotation: 0, callback: v => { if(!gs[v]) return ''; const t = gs[v].label.replace(/ deep$/, '').replace(/^less than /, '< ').replace(/ ft or deeper$/, '+ ft').replace(/ or deeper$/, '+'); const k = t.lastIndexOf(' '); return k > 0 ? [t.slice(0, k), t.slice(k + 1)] : t; }}, grid: {display: false}},
        y: {min: -CL, max: CL, ticks: {color: muted, stepSize: 2, callback: v => (v > 0 ? '+' : '') + v}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: 'Rate, ft/yr (+ = rising, falling drawn down)', color: muted}}}}});
  }
  S.sumCmpCsv = [['source', 'id', 'name', 'lat', 'lon', 'well_depth_ft', 'depth_group', 'supply_well', 'systems', `median_${o.aFrom}_${o.aTo}_ft`, 'years_in_earlier', `median_${o.bFrom}_${o.bTo}_ft`, 'years_in_later', 'water_level_change_ft_plus_rising', 'rate_ft_per_yr_plus_rising'],
    ...ch.sort((x, y) => y.rate - x.rate).map(x => { const w = WL(x.i); return [w.source, w.id, w.name, w.lat, w.lon, x.depth || '', (groups.find(g => g.k === x.g) || {}).label, x.own ? 'yes' : 'no', x.sys.join('; '), +x.a.toFixed(2), x.nA, +x.b.toFixed(2), x.nB, +NMW.risingRate(x.chg).toFixed(2), +NMW.risingRate(x.rate).toFixed(3)]; })];
}
// pumping in the same two periods, by the systems-now grouping
function renderSumPumpCmp(){
  const box = $('sum-pcmp-t'); if(!box) return;
  const o = sumOpt(), b = depthBounds(o.bounds);
  if(!(o.aTo >= o.aFrom && o.bTo >= o.bFrom && o.bFrom > o.aTo)){ box.innerHTML = ''; return; }
  // every metered system listed is accounted for: compared (on every year, or on the years it has), or said why not
  const A = yrRange(o.aFrom, o.aTo), B = yrRange(o.bFrom, o.bTo), all = listRows().filter(s => s._pumpYrs.size).map(s => Object.assign({s}, pumpPeriods(s, A, B)));
  const per = all.filter(p => p.kind === 'both' && p.a > 0 && (!o.pFull || p.full)), met = all.length;
  const nFull = all.filter(p => p.kind === 'both' && p.a > 0 && p.full).length, nPart = all.filter(p => p.kind === 'both' && p.a > 0 && !p.full).length;
  const nA = all.filter(p => p.kind === 'onlyA').length, nB = all.filter(p => p.kind === 'onlyB').length, nNone = all.filter(p => p.kind === 'none' || (p.kind === 'both' && !(p.a > 0))).length;
  const why = `<p class="hint">Of the ${met} metered systems listed: <b>${nFull}</b> reported on every meter in every year of both periods; <b>${nPart}</b> have some years or meters missing and are compared on the years they have (each meter averaged over its years; less certain)${o.pFull ? ', left out here because <i>only complete records</i> is on' : ''}. Not compared: ${nA} with figures only in ${o.aFrom}–${o.aTo}, ${nB} only in ${o.bFrom}–${o.bTo}, ${nNone} with none in either period${S.partialYr && B.includes(S.partialYr) ? ` (${S.partialYr} is still partial and left out)` : ''}. Each system's pumping (CSV) lists all ${met}.</p>`;
  S.sumPCmpCsv = [['pws_id', 'name', 'county', 'people', 'compared', `mean_af_${o.aFrom}_${o.aTo}`, `mean_af_${o.bFrom}_${o.bTo}`, 'change_pct', 'complete_record', `years_with_figures_${o.aFrom}_${o.aTo}`, `years_with_figures_${o.bFrom}_${o.bTo}`, 'meters_used', 'meters_metered', 'notes'],
    ...all.map(p => { const ok = p.kind === 'both' && p.a > 0; return [p.s.id, p.s.name, p.s.county, p.s.pop, ok ? 'yes' : p.kind === 'onlyA' ? 'no: figures only in the earlier period' : p.kind === 'onlyB' ? 'no: figures only in the later period' : 'no: no figures in either period',
      ok ? +p.a.toFixed(3) : '', ok ? +p.b.toFixed(3) : '', ok ? +((p.b / p.a - 1) * 100).toFixed(1) : '', ok ? (p.full ? 'yes' : 'no') : '', ok ? p.yA : '', ok ? p.yB : '', p.meters, p.of, p.why || '']; })];
  if(!per.length){ box.innerHTML = `<p class="hint">None of the ${met} metered systems listed has figures in both ${o.aFrom}–${o.aTo} and ${o.bFrom}–${o.bTo}.</p>` + why; return; }
  const key = sumGroupOf(o.by, b), G = new Map(); per.forEach(p => { const [k, label] = key(p.s); if(!G.has(k)) G.set(k, {k, label, rs: []}); G.get(k).rs.push(p); });
  const st = (label, rs) => { const a = rs.reduce((t, p) => t + p.a, 0), bb = rs.reduce((t, p) => t + p.b, 0), c = rs.filter(p => p.a > 0).map(p => (p.b / p.a - 1) * 100);
    return {label, n: rs.length, nPart: rs.filter(p => !p.full).length, a, b: bb, chg: a > 0 ? (bb / a - 1) * 100 : NaN, med: median(c), up: c.filter(v => v > 10).length, down: c.filter(v => v < -10).length}; };
  const T = [...G.values()].sort((x, y) => y.rs.length - x.rs.length).map(g => st(g.label, g.rs)); if(T.length > 1) T.push(st('All', per));
  const sg = v => !isFinite(v) ? '–' : (v > 0 ? '+' : '') + fmt(v) + '%';
  box.innerHTML = `<table class="sumt"><thead><tr><th>${esc((SUM_BY.find(x => x[0] === o.by) || [])[1] || '')}</th><th title="Systems compared (of them, with some years or meters missing)">Systems</th><th>Mean AF/yr ${o.aFrom}–${o.aTo}</th><th>Mean AF/yr ${o.bFrom}–${o.bTo}</th><th>Change in total</th><th title="Median of each system's own change">Median system change</th><th>Systems up over 10%</th><th>Down over 10%</th></tr></thead>
    <tbody>${T.map((t, j) => `<tr class="${j === T.length - 1 && T.length > 1 ? 'tot' : ''}"><td class="nm">${esc(t.label)}</td><td>${t.n}${t.nPart ? `<small class="blk">${t.nPart} partial</small>` : ''}</td><td>${fmt(t.a, t.a < 100 ? 1 : 0)}</td><td>${fmt(t.b, t.b < 100 ? 1 : 0)}</td><td>${sg(t.chg)}</td><td>${sg(t.med)}</td><td>${t.up}</td><td>${t.down}</td></tr>`).join('')}</tbody></table>` + why;
}
// the systems listed against the state: median and middle half of each pumping measure, by group
function renderSumPState(){
  const box = $('sum-pstate-t'); if(!box) return;
  const o = sumOpt(), key = sumGroupOf(o.by, depthBounds(o.bounds)), G = new Map();
  const statOf = rs => { const out = {n: rs.length}; PUMP_MEASURES.forEach(m => { const v = rs.map(m.v).filter(x => x != null && m.ok(x)); out[m.k] = {n: v.length, med: median(v), q1: quant(v, .25), q3: quant(v, .75)}; }); return out; };
  const met = listRows().filter(s => s._pumpYrs.size);
  met.forEach(s => { const [k, label] = key(s); if(!G.has(k)) G.set(k, {label, rs: []}); G.get(k).rs.push(s); });
  const T = [...G.values()].sort((a, b) => b.rs.length - a.rs.length).map(g => Object.assign({label: g.label}, statOf(g.rs)));
  if(T.length > 1) T.push(Object.assign({label: 'All systems listed', cls: 'tot'}, statOf(met)));
  const R = refScope(); T.push(Object.assign({label: 'New Mexico, statewide', cls: 'tot state'}, R, {n: R.systems}));
  const cell = (st, m) => st && st.n ? `${m.f(st.med)}<small class="blk">${m.f(st.q1)} to ${m.f(st.q3)} · ${st.n}</small>` : '–';
  box.innerHTML = `<table class="sumt"><thead><tr><th>${esc((SUM_BY.find(x => x[0] === o.by) || [])[1] || '')}</th><th>Metered systems</th>${PUMP_MEASURES.map(m => `<th title="${esc(m.how)}">${esc(m.k === 'gpcd' ? 'Gallons per person per day' : m.k === 'chg' ? 'Change' : 'Latest year')}</th>`).join('')}</tr></thead>
    <tbody>${T.map(t => `<tr class="${t.cls || ''}"><td class="nm">${esc(t.label)}</td><td>${fmt(t.n)}</td>${PUMP_MEASURES.map(m => `<td>${cell(t[m.k], m)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${met.length ? '' : '<p class="hint">None of the systems listed has metered pumping.</p>'}`;
  S.sumPStateCsv = [['group', 'metered_systems', ...PUMP_MEASURES.flatMap(m => [`${m.k}_median`, `${m.k}_25th_percentile`, `${m.k}_75th_percentile`, `${m.k}_systems`])],
    ...T.map(t => [t.label, t.n, ...PUMP_MEASURES.flatMap(m => { const st = t[m.k]; return st && st.n ? [+st.med.toFixed(2), +st.q1.toFixed(2), +st.q3.toFixed(2), st.n] : ['', '', '', 0]; })])];
}
// card 4: metered pumping by year
function renderSumPump(){
  const cv = $('sum-pump-canvas'); if(!cv) return; const old = Chart.getChart(cv); if(old) old.destroy();
  const o = sumOpt(), b = depthBounds(o.bounds), muted = cssv('--muted'), ink = cssv('--ink-2');
  const met = listRows().filter(s => s._pumpYrs.size), all = [...new Set(met.flatMap(s => [...s._pumpYrs.keys()]))].filter(y => y !== S.partialYr && y >= o.pFrom).sort((x, y) => x - y);
  if(!all.length){ $('sum-pump-find').innerHTML = met.length ? `No metered pumping in or after ${o.pFrom}.` : 'None of the systems listed has metered pumping on a matched OSE record.'; S.sumPumpCsv = []; return; }
  const yrs = yrRange(all[0], all[all.length - 1]);
  const use = o.pSame ? met.filter(s => yrs.every(y => s._pumpYrs.has(y))) : met;
  const G = groupRows(use, o.by, b), stack = G.length > 1 && G.length <= 8;
  const DG = depthGroups(b);   // depth groups keep their shallow-to-deep colours
  const pal = document.documentElement.dataset.theme === 'dark' ? ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
    : ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];   // fixed categorical order, validated for both themes
  const gv = G.map(g => ({label: g.label, v: yrs.map(y => g.rows.reduce((t, s) => t + (s._pumpYrs.get(y) || 0), 0))}));   // every group, for the tooltip and the CSV
  const n = yrs.map(y => use.filter(s => s._pumpYrs.has(y)).length), tot = yrs.map(y => use.reduce((t, s) => t + (s._pumpYrs.get(y) || 0), 0));
  const ds = (stack ? G : [{label: 'Metered pumping', rows: use}]).map((g, j) => ({label: g.label, data: yrs.map(y => g.rows.reduce((t, s) => t + (s._pumpYrs.get(y) || 0), 0)), backgroundColor: !stack ? cssv('--accent') : o.by === 'depth' ? ((DG.find(x => x.label === g.label) || {}).col || pal[j]) : pal[j], borderColor: cssv('--surface-1'), borderWidth: stack ? {top: 2} : 0, borderRadius: 2, stack: 'p'}));
  $('sum-pump-find').innerHTML = use.length ? `<b>${use.length}</b> system${use.length === 1 ? '' : 's'}${o.pSame ? ` reporting in every year ${yrs[0]}–${yrs[yrs.length - 1]}` : ` with metered pumping (${n[n.length - 1]} reporting in ${yrs[yrs.length - 1]})`}; <b>${fmt(tot[tot.length - 1])}</b> AF in ${yrs[yrs.length - 1]}${S.partialYr ? ` (${S.partialYr} is partial and left out)` : ''}.${G.length > 8 ? ` ${G.length} groups are too many to tell apart by colour, so the bars show the total; hover a year, or use the CSV, for every group.` : ''}`
    : `None of the ${met.length} metered systems listed reported in every year ${yrs[0]}–${yrs[yrs.length - 1]}. Choose a later first year.`;
  if(use.length) new Chart(cv.getContext('2d'), {type: 'bar', data: {labels: yrs.map(String), datasets: ds}, options: {responsive: true, maintainAspectRatio: false, animation: false, interaction: {mode: 'index', intersect: false},
    plugins: {legend: {display: stack, labels: {color: ink, boxWidth: 10}}, tooltip: {callbacks: {label: c => `${c.dataset.label}: ${fmt(c.parsed.y, c.parsed.y < 100 ? 1 : 0)} AF`, footer: it => { const k = it[0].dataIndex, head = `Total ${fmt(tot[k])} AF · ${n[k]} systems reporting`; if(stack || G.length < 2) return head;
      return [head, ...gv.map(g => [g.label, g.v[k]]).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]).map(([l, v]) => `${l}: ${fmt(v, v < 100 ? 1 : 0)} AF`)]; }}}},
    scales: {x: {stacked: true, ticks: {color: muted}, grid: {display: false}}, y: {stacked: true, beginAtZero: true, ticks: {color: muted}, grid: {color: 'rgba(125,136,115,.2)'}, title: {display: true, text: 'Acre-feet (OSE year)', color: muted}}}}});
  S.sumPumpCsv = [['ose_year', 'systems_reporting', 'total_af', ...(G.length > 1 ? gv.map(g => g.label + '_af') : [])], ...yrs.map((y, k) => [y, n[k], +tot[k].toFixed(2), ...(G.length > 1 ? gv.map(g => +g.v[k].toFixed(2)) : [])])];
}
let sumT = null;
const sumRowsKey = () => listRows().map(s => s.id).join() + '|' + S.f.radius + '|' + S.f.since;
// after the list changes: the whole summary when the systems listed changed, else only the systems-now table (Level now filling in)
function scheduleSummary(){ const p = $('pane-summary'); if(!p || p.hidden) return; clearTimeout(sumT);
  sumT = setTimeout(() => { if(sumRowsKey() === S.sumRowsKey) renderSumNow(); else renderSummary(); }, 150); }

function beforePrint(){ Object.values(Chart.instances).forEach(c => { const id = c.canvas.id, half = id === 'cmp-canvas' || id === 'k-canvas'; try{ c.resize(half ? 340 : 700, id === 'lv-canvas' ? 290 : 210); }catch(e){} }); }
function afterPrint(){ requestAnimationFrame(resizeCharts); }
function doPrint(){ beforePrint(); setTimeout(() => window.print(), 80); }
window.addEventListener('beforeprint', beforePrint); window.addEventListener('afterprint', afterPrint);

function refresh(){ S._gq = null; derive(); S.lvl.clear(); S.lvlGen = (S.lvlGen || 0) + 1; renderList(); renderMapSystems(); renderWellsLayer(); if(S.sel) renderDetail(); renderPeek(); }
function applyTheme(t){
  document.documentElement.dataset.theme = t; store.set('swsTheme', t);
  const tc = document.querySelector('meta[name="theme-color"]'); if(tc) tc.content = t === 'dark' ? '#171f16' : '#ffffff';
  if(S.map){ setTiles(); renderMapSystems(); renderLayers(); if(S.sel) renderDetail(); if(S.tab === 'summary') renderSummary(); }
}

// ---- notes by touch: the explanations kept in title attributes (hover notes with a mouse) shown in a bubble. A tap on a value or
// label shows its note; on a button, row or link (where a tap does something), press and hold instead. Tap anywhere to close.
function setupTips(){
  const tip = document.createElement('div'); tip.id = 'tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  const ACT = 'button, a, input, select, textarea, summary, label, th[data-k], tr[data-id], .leaflet-interactive, [data-png]';
  const hide = () => { tip.hidden = true; }, noteOf = el => { const t = el && el.closest('[title]'); return t && t.getAttribute('title') ? t : null; };
  const show = el => {
    tip.textContent = el.getAttribute('title'); tip.hidden = false;
    const r = el.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 16); tip.style.maxWidth = w + 'px';
    const tw = tip.offsetWidth, th = tip.offsetHeight, below = r.bottom + 8 + th < window.innerHeight - 70;
    tip.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2)) + 'px';
    tip.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - th - 8)) + 'px';
  };
  let timer = null, held = false, x0 = 0, y0 = 0;
  document.addEventListener('pointerdown', e => { held = false; if(e.pointerType === 'mouse') return; const el = noteOf(e.target); if(!el) return; x0 = e.clientX; y0 = e.clientY;
    clearTimeout(timer); timer = setTimeout(() => { held = true; show(el); if(navigator.vibrate) try{ navigator.vibrate(10); }catch(err){} }, 480); }, {passive: true});
  document.addEventListener('pointermove', e => { if(timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10){ clearTimeout(timer); timer = null; } }, {passive: true});
  ['pointerup', 'pointercancel'].forEach(k => document.addEventListener(k, () => { clearTimeout(timer); timer = null; }, {passive: true}));
  // a hold opened the note: swallow the click it ends with, so the button or row doesn't act as well
  document.addEventListener('click', e => { if(held){ held = false; e.preventDefault(); e.stopPropagation(); return; }
    if(!tip.hidden){ hide(); if(e.target.closest('#tip')) return; }
    const el = noteOf(e.target); if(el && !e.target.closest(ACT) && (e.pointerType ? e.pointerType !== 'mouse' : matchMedia('(hover: none)').matches)) show(el); }, true);
  document.addEventListener('contextmenu', e => { if(held || noteOf(e.target)) e.preventDefault(); });
  ['scroll', 'resize'].forEach(k => window.addEventListener(k, hide, {passive: true, capture: true}));
  document.addEventListener('keydown', e => { if(e.key === 'Escape') hide(); });
}

// ---- the welcome card: how to use the tool, what it holds, tips. It opens every time the tool opens until "Don't show this" is
// ticked (kept in this browser); Help reopens it, and unticking the box there brings it back.
function welcomeHtml(){
  const b = s => `<b>${s}</b>`;
  const sec = (h, items, ol) => `<section class="wel-sec"><h3>${h}</h3><${ol ? 'ol' : 'ul'}>${items.map(x => `<li>${x}</li>`).join('')}</${ol ? 'ol' : 'ul'}></section>`;
  return `<p class="wel-lead">${tx(`For New Mexico's small community water systems: whether water levels are measured, how they compare with normal, how much is pumped, and what to do before and during drought. Built for the NMBGMR project <i>Enhancing drought resilience of small community drinking water systems in New Mexico</i>.`,
      `Para los sistemas comunitarios de agua pequeños de Nuevo México: si se mide el nivel del agua, cómo se compara con lo normal, cuánto se bombea y qué hacer antes y durante una sequía. Hecha para el proyecto del NMBGMR <i>Mejorar la resiliencia a la sequía de los sistemas comunitarios pequeños de agua potable en Nuevo México</i>.`)}</p>
  <div class="wel-grid">
  ${sec(tx('How to use it', 'Cómo usarla'), [
    tx(`${b('Choose where')} in the left panel (${b('Choose')} on a phone): ${b('Area Filter')} picks counties, watersheds, or an area you draw or upload; ${b('Data Filters')} narrows by name, size, monitoring, drought and pumping.`,
       `${b('Elija dónde')} en el panel izquierdo (${b('Elegir')} en un teléfono): el ${b('Filtro de área')} elige condados, cuencas, o un área que dibuje o suba; ${b('Filtros de datos')} reduce por nombre, tamaño, monitoreo, sequía y bombeo.`),
    tx(`${b('Pick a system')} in the ${b('Systems')} list or on the map.`, `${b('Elija un sistema')} en la lista de ${b('Sistemas')} o en el mapa.`),
    tx(`${b('Read its tabs')}: ${b('Overview')}, ${b('Water levels')}, ${b('Drought')} and ${b('Pumping')}. ${b('Summary')} covers every system listed.`,
       `${b('Lea sus pestañas')}: ${b('Panorama')}, ${b('Niveles de agua')}, ${b('Sequía')} y ${b('Bombeo')}. El ${b('Resumen')} abarca todos los sistemas de la lista.`),
    tx(`${b('Print or share')}: ${b('Board summary')} prints one page for a board or council; ${b('Copy link')} shares exactly what you see.`,
       `${b('Imprima o comparta')}: el ${b('Resumen para la junta')} imprime una página para una junta o un concejo; ${b('Copiar enlace')} comparte exactamente lo que ve.`)], true)}
  ${sec(tx('What a system\'s page holds', 'Qué tiene la página de un sistema'), [
    tx(`${b('Status and drought triggers')}: the latest water level against the well's own normal range, with Watch, Warning and Critical levels you can set with the operator.`,
       `${b('Estado y umbrales de sequía')}: el nivel del agua más reciente frente al rango normal del propio pozo, con niveles de Vigilancia, Advertencia y Crítico que puede fijar con el operador.`),
    tx(`${b('Drought')}: this week's Drought Monitor and its history since 2000, precipitation since 1895 and how closely the well follows it, and drought impacts reported in the county.`,
       `${b('Sequía')}: el Monitor de Sequía de esta semana y su historial desde 2000, la precipitación desde 1895 y qué tanto la sigue el pozo, y los impactos de la sequía reportados en el condado.`),
    tx(`${b('Pumping and water rights')}: metered pumping by year with data checks, gallons per person per day, and the OSE water rights beside it.`,
       `${b('Bombeo y derechos de agua')}: el bombeo medido por año con revisión de los datos, galones por persona por día y los derechos de agua de la OSE al lado.`),
    tx(`${b('Wells and background')}: supply wells matched to OSE records and to wells with water levels; wildfire, colonias, funding projects, aquifer tests and inactive sources.`,
       `${b('Pozos y contexto')}: pozos de suministro enlazados a registros de la OSE y a pozos con niveles; incendios, colonias, proyectos con financiamiento, pruebas de acuífero y fuentes inactivas.`),
    tx(`${b('System support')}: what the findings point to in WaterTAP's terms, where to get help, RCAC in New Mexico and NM Rural Water Association programs.`, `${b('Apoyo al sistema')}: a qué apuntan los resultados en los términos de WaterTAP, dónde pedir ayuda, RCAC en Nuevo México y los programas de la Asociación de Agua Rural de Nuevo México.`)])}
  ${sec(tx('Tips', 'Consejos'), [
    tx(`${b('Map · Data · Side by side')} at the top changes the layout. On a phone, the bar at the bottom switches between Choose, Map and Data.`,
       `${b('Mapa · Datos · Lado a lado')} arriba cambia la disposición. En un teléfono, la barra de abajo cambia entre Elegir, Mapa y Datos.`),
    tx(`${b('Legend and layers')} on the map is grouped: systems and wells, drought, wildfire (perimeters and the Forest Service hazard rating), flood (FEMA zones and where FEMA has mapped), and community and boundaries. Hover a layer for a short reading, click for the details.`,
       `${b('Leyenda y capas')} en el mapa está agrupado: sistemas y pozos, sequía, incendios (perímetros y la clasificación de peligro del Servicio Forestal), inundación (zonas de FEMA y dónde FEMA ha mapeado), y comunidad y límites. Pase el puntero sobre una capa para una lectura breve, haga clic para los detalles.`),
    tx(`Hover over a label, or press and hold it on a phone, to see what it means.`, `Pase el cursor sobre una etiqueta, o manténgala presionada en un teléfono, para ver qué significa.`),
    tx(`${b('Your choices')} (candidates, accepted matches, triggers, notes) stay in this browser; ${b('Save as file')} under the Systems list shares them.`,
       `${b('Sus decisiones')} (candidatos, enlaces aceptados, umbrales, notas) se quedan en este navegador; ${b('Guardar como archivo')} bajo la lista de Sistemas las comparte.`),
    tx(`${b('CSV downloads')} under the Systems list: the screening table, well matches and pumping checks for every system listed.`,
       `${b('Descargas CSV')} bajo la lista de Sistemas: la tabla de evaluación, los enlaces de pozos y la revisión del bombeo de todos los sistemas de la lista.`),
    tx(`${b('ES')} switches to Spanish; the round button switches light and dark.`, `${b('EN')} cambia a inglés; el botón redondo cambia entre claro y oscuro.`)])}
  ${sec(tx('Help and data', 'Ayuda y datos'), [
    tx(`The ${b('?')} button at the top opens the full Help: search it, and read how each status, trigger and check is worked out, and its limits.`,
       `El botón ${b('?')} arriba abre la Ayuda completa: búsquela y lea cómo se calcula cada estado, umbral y revisión, y sus límites.`),
    tx(`Data: NMED Drinking Water Bureau sources; the State Engineer's well records, meter reports and water rights; water levels from the NM Unified Water Data API (NMBGMR, USGS and others); the U.S. Drought Monitor; PRISM precipitation; and datasets from the Public Water Data Catalog.`,
       `Datos: fuentes del Buró de Agua Potable de NMED; los registros de pozos, reportes de medidores y derechos de agua de la Oficina del Ingeniero Estatal; niveles del agua de la NM Unified Water Data API (NMBGMR, USGS y otros); el Monitor de Sequía de EE. UU.; la precipitación de PRISM; y conjuntos de datos del Catálogo Público de Datos del Agua.`),
    tx(`It is a screening tool: the system and its operator know their own needs, and the triggers are planning values, not regulatory limits.`,
       `Es una herramienta de evaluación: el sistema y su operador conocen sus propias necesidades, y los umbrales son valores de planificación, no límites reglamentarios.`)])}
  </div>`;
}
let welReturn = null;
function openWelcome(){
  const m = $('welcome-modal'); if(!m) return;
  $('wel-title').textContent = tx('Welcome to the Small Water Systems Drought Tool', 'Bienvenido a la Herramienta de Sequía para Sistemas de Agua Pequeños');
  $('wel-body').innerHTML = welcomeHtml();
  $('wel-off').checked = !!store.get('swsWelcomeOff', false);
  $('wel-off-t').textContent = tx('Don\'t show this when the tool opens (Help can open it again)', 'No mostrar al abrir la herramienta (la Ayuda puede abrirla de nuevo)');
  $('wel-help').textContent = tx('Open the full Help', 'Abrir la Ayuda completa'); $('wel-start').textContent = tx('Start', 'Empezar');
  $('wel-close').setAttribute('aria-label', tx('Close', 'Cerrar'));
  welReturn = document.activeElement; m.classList.remove('hidden'); $('wel-body').scrollTop = 0; $('wel-start').focus({preventScroll: true});
}
function closeWelcome(){
  const m = $('welcome-modal'); if(!m || m.classList.contains('hidden')) return;
  m.classList.add('hidden'); if(welReturn && welReturn.focus && document.contains(welReturn)) welReturn.focus({preventScroll: true}); welReturn = null;
}
function setupWelcome(){
  if(!$('welcome-modal')) return;
  $('wel-close').addEventListener('click', closeWelcome); $('wel-start').addEventListener('click', closeWelcome);
  $('wel-help').addEventListener('click', () => { closeWelcome(); $('help-modal').classList.remove('hidden'); });
  $('wel-off').addEventListener('change', e => store.set('swsWelcomeOff', e.target.checked));
  $('welcome-modal').addEventListener('click', e => { if(e.target.id === 'welcome-modal') closeWelcome(); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') closeWelcome();
    if(e.key === 'Tab' && !$('welcome-modal').classList.contains('hidden')){   // keep the focus inside the card while it's open
      const f = [...$('welcome-modal').querySelectorAll('button, input, a[href], [tabindex="0"]')].filter(x => x.offsetParent !== null);
      if(f.length && e.shiftKey && document.activeElement === f[0]){ e.preventDefault(); f[f.length - 1].focus(); }
      else if(f.length && !e.shiftKey && document.activeElement === f[f.length - 1]){ e.preventDefault(); f[0].focus(); } } });
  // the link in Help (the Spanish Help replaces the body, so it's found by delegation)
  $('help-body').addEventListener('click', e => { if(e.target.closest('#wel-open')){ e.preventDefault(); $('help-modal').classList.add('hidden'); openWelcome(); } });
  if(!store.get('swsWelcomeOff', false) && !matchMedia('print').matches) openWelcome();
}

// ---- start ----------------------------------------------------------------------------------------------------------------------
// If start-up fails (for example after a browser has kept an older copy of one file, or saved settings an older version wrote),
// the saved list and layout settings are cleared and the page reloads once; if it fails again the error is shown.
const SETTINGS_KEYS = ['swsFilt', 'swsSideW', 'swsPanelW', 'swsSideShut', 'swsPanelShut', 'swsView', 'swsSideTab', 'swsTab', 'swsLegendShut', 'swsSort', 'swsSel', 'swsDmArea', 'swsMapH', 'swsMapHidden', 'swsMView'];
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
  document.querySelectorAll('#view-switch button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view))); syncView();
  { let t = 0; const fit = () => { cancelAnimationFrame(t); t = requestAnimationFrame(fitPills); };
    new ResizeObserver(fit).observe($('topbar')); ['pill-data', 'pill-dm'].forEach(id => new MutationObserver(fit).observe($(id), {childList: true, characterData: true, subtree: true})); fit(); }
  $('help-body').addEventListener('input', e => { if(e.target.id === 'help-search') helpSearch(e.target.value); });
  $('help-body').addEventListener('click', e => { const a = e.target.closest('a[data-hsec]'); if(!a) return; e.preventDefault();
    const d = $(a.dataset.hsec); if(d){ d.open = true; d.scrollIntoView({block: 'start', behavior: 'smooth'}); } });
  if($('lang-toggle')){ const es = lang() === 'es', b = $('lang-toggle'); b.textContent = es ? 'EN' : 'ES';
    b.setAttribute('aria-label', es ? 'View in English' : 'Ver en español'); b.title = es ? 'View in English' : 'Ver en español'; b.setAttribute('lang', es ? 'en' : 'es'); b.setAttribute('data-no-i18n', '');
    b.addEventListener('click', () => { store.set('sws-lang', es ? 'en' : 'es'); const u = new URL(location.href); u.searchParams.delete('lang'); location.replace(u.toString()); }); }
  $('help-toggle').addEventListener('click', () => $('help-modal').classList.remove('hidden'));
  $('help-close').addEventListener('click', () => $('help-modal').classList.add('hidden'));
  $('help-modal').addEventListener('click', e => { if(e.target.id === 'help-modal') $('help-modal').classList.add('hidden'); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') $('help-modal').classList.add('hidden'); });
  setupWelcome();
  if(!D || !S.sys.length){ $('panel-head').innerHTML = '<div class="empty"><b>The data file is missing.</b><br>Put <code>data/water-systems.js</code> in this folder; build it with <code>python tools/build_water_systems.py</code>.</div>'; $('pill-data').textContent = 'No data file'; return; }
  $('pill-data').innerHTML = `<b>${S.sys.length.toLocaleString()}</b> public water systems · data ${esc(D.gen)}${D.harvest_through ? ' · meters through ' + D.harvest_through : ''}`;
  menuNote();
  migrateTriggers(); applyProjectDecisions();
  if(USDM){ const t = document.querySelector('#panel-tabs .dtab[data-pane="drought"]'); if(t) t.textContent = 'Drought'; }   // the history is switched on
  const fromLink = readHash();
  const redraw = S.redraw = () => { renderList(); renderMapSystems(); try{ history.replaceState(null, '', viewHash()); }catch(e){} };
  const syncControls = () => {
    document.querySelectorAll('#kind button').forEach(x => x.classList.toggle('active', x.dataset.k === S.f.kind));
    $('f-mdw').checked = !!S.f.mdw; $('f-size').value = S.f.size; $('f-type').value = S.f.type; $('f-office').value = S.f.office; $('f-pump').value = S.f.pump; $('f-cand').checked = !!S.f.cand;
    $('f-radius').value = String(S.f.radius); $('f-since').value = String(S.f.since); $('f-dtol').value = String(S.f.depthTol); $('f-unk').checked = !!S.f.unk; $('f-geo').checked = S.f.geo !== false; $('q').value = S.f.q || '';
  };
  const setF = (k, v) => { S.f[k] = v; saveFilters(); redraw(); };
  document.querySelectorAll('#kind button').forEach(b => b.addEventListener('click', () => { S.f.kind = b.dataset.k; syncControls(); saveFilters(); redraw(); }));
  $('f-office').innerHTML = '<option value="">Any NMED office</option>' + [...new Set(S.sys.map(s => s.office).filter(Boolean))].sort().map(o => `<option value="${esc(o)}">NMED ${esc(o)}</option>`).join('');
  [['f-size', 'size'], ['f-type', 'type'], ['f-office', 'office'], ['f-pump', 'pump']].forEach(([id, k]) => $(id).addEventListener('change', e => setF(k, e.target.value)));
  $('f-cand').addEventListener('change', e => setF('cand', e.target.checked));
  $('f-mdw').addEventListener('change', e => setF('mdw', e.target.checked));
  const live = (id, ok, apply) => { let t = null; $(id).addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { const v = +e.target.value; if(e.target.value !== '' && ok(v)) apply(v); }, 300); }); };
  live('f-radius', v => v > 0 && v <= 5, v => { if(v === S.f.radius) return; S.f.radius = v; saveFilters(); refresh(); redraw(); });
  live('f-dtol', v => v >= 0 && v <= 100 && v === Math.round(v), v => { if(v === S.f.depthTol) return; S.f.depthTol = v; saveFilters(); refresh(); redraw(); });
  $('f-radius').addEventListener('change', e => { const v = +e.target.value; if(!(v > 0)){ e.target.value = S.f.radius; return; } const r = Math.min(5, v); e.target.value = r; if(r === S.f.radius) return; S.f.radius = r; saveFilters(); refresh(); redraw(); });
  $('f-dtol').addEventListener('change', e => { const v = Math.round(+e.target.value); if(!(v >= 0 && v <= 100)){ e.target.value = S.f.depthTol; toast('Enter a percentage from 0 (any depth) to 100'); return; } e.target.value = v; if(v === S.f.depthTol) return; S.f.depthTol = v; saveFilters(); refresh(); redraw(); });
  $('f-unk').addEventListener('change', e => { S.f.unk = e.target.checked; saveFilters(); refresh(); redraw(); });
  $('f-geo').addEventListener('change', e => { S.f.geo = e.target.checked; saveFilters(); refresh(); redraw(); });
  $('f-since').max = new Date().getFullYear();
  $('f-since').addEventListener('change', e => { const v = Math.round(+e.target.value); if(!(v >= 1900 && v <= new Date().getFullYear())){ e.target.value = S.f.since; toast('Enter a year from 1900 to ' + new Date().getFullYear()); return; } S.f.since = v; saveFilters(); refresh(); redraw(); });
  const facet = (box, attr, key) => $(box).addEventListener('change', e => { const v = e.target.getAttribute(attr); if(v == null) return; const off = new Set(S.f[key]); e.target.checked ? off.delete(v) : off.add(v); setF(key, [...off]); });
  facet('f-mon', 'data-mon', 'monOff'); facet('f-dm', 'data-dm', 'dmOff'); facet('f-lvl', 'data-lvl', 'lvlOff');
  $('f-clear').addEventListener('click', () => { Object.assign(S.f, {mdw: false, size: '', type: '', office: '', pump: '', cand: false, monOff: [], dmOff: [], lvlOff: []}); syncControls(); saveFilters(); redraw(); });
  let qt = null; $('q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.f.q = e.target.value; redraw(); }, 150); });
  // area
  const h8 = fillAreaOptions();
  ['county', 'huc8', 'huc10'].forEach(k => $('a-' + k).addEventListener('change', e => { const v = e.target.value; e.target.value = ''; if(!v) return;
    if(S.f.areas.some(a => a.k === k && a.v === v)) removeArea(k + ':' + v); else addArea({k, v}); }));   // picking a chosen one (✓) again removes it
  $('btn-draw').addEventListener('click', startDraw); $('draw-finish').addEventListener('click', finishDraw); $('draw-cancel').addEventListener('click', endDraw);
  $('a-file').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if(!fs.length) return; const nm = fs.map(f => f.name).join(' + ');
    loadBoundary(fs).then(() => toast('Area added: ' + nm), err => toast('Could not use ' + nm + ': ' + (err.message || err))); });
  $('area-now').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return;
    if(b.id === 'area-clear') setAreas([]); else if(b.id === 'area-zoom'){ zoomArea(); mview('map'); } else if(b.classList.contains('area-rm')) removeArea(b.dataset.key); });
  $('side-sum').addEventListener('click', e => { if(e.target.id === 'sum-open'){ setTab('list'); mview('panel'); } if(e.target.id === 'sum-reset') resetChoices(); });
  // the two resets: what is chosen (area, search and filters) and what the map shows (layers, basemap, view)
  const resetChoices = () => {
    endDraw(); const d = defaultFilters(), moved = S.f.radius !== d.radius || S.f.since !== d.since || S.f.depthTol !== d.depthTol || S.f.unk !== d.unk || S.f.geo !== d.geo;
    S.f = Object.assign(d, {basemap: S.f.basemap, lay: S.f.lay}); saveFilters(); syncControls(); prepArea(); syncAreaControls(); drawArea(false);
    if(moved) refresh(); redraw(); toast('Area and filters reset: small community systems in all of New Mexico. The map and your choices are kept.'); };
  const resetMap = () => {
    endDraw(); S.f.lay = defaultFilters().lay; S.f.basemap = 'terrain'; saveFilters();
    document.querySelectorAll('input[data-lay]').forEach(i => { i.checked = false; }); $('basemap').value = 'terrain'; setTiles(); renderLayers(); renderMapSystems();
    if(S.f.areas.length && S.areaBounds) zoomArea(); else S.map.setView([34.4, -106.1], 6);
    toast('Map reset: layers off, terrain basemap' + (S.f.areas.length ? ', zoomed to the area' + (S.f.areas.length > 1 ? 's' : '') : ', all of New Mexico')); };
  $('map-reset').addEventListener('click', resetMap);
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
  ['count', 'pane-summary'].forEach(id => $(id).addEventListener('click', e => { if(e.target.closest('[data-unsel]')) clearSel(); }));
  $('csv-list').addEventListener('click', listCsv); $('csv-matches').addEventListener('click', matchesCsv);
  $('csv-pumpqc').addEventListener('click', () => downloadCsv('small_water_systems_pumping_checks_' + today + '.csv', pumpQcCsv(listRows())));
  $('dec-save').addEventListener('click', saveDecisions);
  $('dec-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if(f) loadDecisionsFile(f).catch(err => toast('Could not read ' + f.name + ': ' + (err.message || err))); });
  $('btn-link').addEventListener('click', () => { const url = location.href.split('#')[0] + viewHash();
    const ok = () => toast('Link copied: it opens this system with this area and these filters'), fail = () => { window.prompt('Copy this link:', url); };
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, fail); else fail(); });
  $('btn-reset').addEventListener('click', () => {
    endDraw(); S.f = Object.assign(defaultFilters(), {q: ''}); saveFilters(); syncControls();
    ['swsSideW', 'swsPanelW', 'swsLegendShut', 'swsSort'].forEach(k => store.set(k, null)); S.sort = {k: 'name', dir: 1};
    $('side').style.width = ''; $('panel').style.width = ''; document.body.classList.remove('v-data'); shut('side', false); shut('panel', false);
    document.querySelectorAll('input[data-lay]').forEach(i => { i.checked = false; }); $('basemap').value = 'terrain'; setTiles();
    prepArea(); syncAreaControls(); drawArea(false); refresh(); renderLayers(); redraw(); mview('map'); toast('Settings reset. Candidates, matches, intake depths and triggers are kept.'); });
  syncControls();
  // installable on a phone's home screen: the offline helper keeps the last copy of each file and reading for when the signal drops
  // (https or localhost only; a page opened from disk works without it)
  if('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline helper', e));
  setupLayout(); setupTips(); buildMap(); derive(); prepArea(); syncAreaControls(); renderList(); renderMapSystems(); renderNoSel();
  const saved = fromLink && S.byId.has(fromLink.id) ? fromLink.id : (!fromLink ? store.get('swsSel', null) : null);
  drawArea(!(saved && S.byId.has(saved)));
  if(saved && S.byId.has(saved)) select(saved); else setTab('list');
  loadDrought(); loadHuc8Names(h8);
  window.addEventListener('hashchange', () => { const h = readHash(); if(!h) return; if(h.filters){ syncControls(); prepArea(); syncAreaControls(); drawArea(false); refresh(); redraw(); } if(S.byId.has(h.id) && h.id !== S.sel) select(h.id); });
}
// read-only handle for tests
startSpanish();
window.__sws = {get S(){ return S; }, mview, compact, setupTips, cands, setCand, status, baseline, monthly, markPumped, select, droughtAt, beforePrint, afterPrint};
init();
})();
