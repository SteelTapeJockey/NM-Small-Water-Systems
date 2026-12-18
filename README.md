# NM Small Water Systems Drought Tool

A map-and-table tool for the project *Enhancing drought resilience of small community drinking water systems in New Mexico*
(NMBGMR, 2026–27). It shows which small and very small community water systems (with mutual domestic and water users associations as a filter) have
water-level monitoring, how much they pump, and how their water levels compare with normal. Drought triggers can be set for each
system, and each system's page prints as a summary for hazard-mitigation planning. It runs entirely in the browser; there is nothing
to install and no server to run.

## Open it

- **On your computer:** double-click `index.html`.
- **On GitHub Pages:** put this folder's contents in a repository and turn on Pages (Settings → Pages → deploy from the main branch). `HOW-TO-UPLOAD.txt` has the steps.

Keep the folder structure as it is. `index.html` loads the other files by their relative paths.

## What is in the folder

| Path | What it is | Needed for the site |
|---|---|---|
| `index.html` | The page | yes |
| `css/style.css` | Styles (the same tokens as the Groundwater Chemistry and Hydrograph explorers) | yes |
| `js/app.js` | All of the tool's code | yes |
| `js/nm-water-methods.js`, `tools/nm_water_methods.py` | The rules shared by all the NM water apps: which readings count (disturbed readings, jumps and likely pumped winter readings left out; artesian depths kept), water years, Nov–Feb winters, yearly values (median of monthly means), the trend test, matched wells and + = rising. Same files in every app; don't edit them here | yes / no |
| `data/water-systems.js` | Systems, their supply wells and OSE records, metered pumping, and the wells with water-level readings at and around each system | yes |
| `data/thornburg-network.js` | The Thornburg Monitoring network: PWS IDs of the project's own monitored systems (edited by hand; empty for now) | yes |
| `data/project-decisions.js` | Shared decisions: candidates, well matches, pump intake depths and triggers, saved from the page (empty until someone saves theirs) | yes |
| `data/levels-annual.js` | One depth to water per well per water year (Oct–Sep; the median of its monthly means), for the Summary tab (built for one `water-systems.js`; loaded only when the tab opens) | yes |
| `manifest.webmanifest`, `icons/` | The name and icons for installing it on a phone's home screen | yes |
| `sw.js` | The offline helper for the installed app (fetches fresh first, keeps the last copy) | yes |
| `tools/build_water_systems.py` | Rebuilds `data/water-systems.js` (runs the five scripts below too) | no |
| `tools/catalog_context.py` | Adds the Public Water Data Catalog datasets to each system: OSE water rights and aquifer tests, NMED inactive sources, wildfires, colonias, social vulnerability, basins and regulations, funding projects (run by the full build; also on its own, about a minute) | no |
| `tools/pumping_qc.py` | Metered pumping with the OSE Meter Harvester's meter screening; also runs on its own after a new harvest | no |
| `tools/build_areas.py` | Places each system in a county and a HUC-10 watershed | no |
| `tools/build_levels.py` | Rebuilds `data/levels-annual.js` from every reading in the NM Unified Water Data API (about a minute) | no |
| `tools/check_data.py` | Checks the files before uploading | no |
| `tools/fill_geology.py` | Adds the geologic unit (aquifer) of water-level and supply wells from NMBGMR and USGS records, with the USGS names (run by the full build; also on its own) | no |
| `data/unit-families.js` | Geologic units that count as one aquifer when matching nearby wells (edited by hand; now: basin fill) | yes |
| `tools/fill_wl_depths.py` | Fills the depths of water-level wells that the water-level summary leaves blank, from five other sources (run by the full build; also on its own) | no |
| `data/usdm.js`, `tools/build_drought.py`, `.github/workflows/drought.yml` | The weekly Drought Monitor history since 2000 for New Mexico, its counties and the systems' HUC-10s; refreshed every Friday by the GitHub workflow | no (automatic) |

The data file is a script rather than `.json` so the page also works when opened straight from disk.

## No limits on what is shown, and "Critical", Nov 30, 2026 (late)

- **Nothing is cut by a count any more.** The build kept only the 40 nearest water-level wells per system (before the depth and date
  rules), 5 unconfirmed OSE records per supply well, 25 meter anomalies per record and 260 characters of each explanation; the page
  listed only the 12 nearest nearby wells for the chart (and none with fewer than 3 readings), left old wells with few readings off
  the map's well layer, used at most 240 monthly values in a trend and 200,000 readings per well, took at most four depth groups in
  the Summary, needed 5 wells for a year in the Summary's lines, left pumping changes beyond ±500% out of the statewide figures,
  and named only 3 systems per well in a tooltip. All of these are gone. Every well within 5 mi of a system is now in the data file
  (21,624 wells, was 12,578; 9.0 MB of the 15 MB limit). At the default 2 mi, 10 small systems that showed *none* now show a
  nearby well (Dexter, Fambrough, Overlook, Milan, Santa Fe County West Sector and others). Years in the Summary's lines with fewer
  than 10 wells are drawn hollow. A nearby well with fewer than 3 readings is the default chart well only when nothing else is offered.
- **Nothing is left out for its amount.** Gallons per person per day under 20 or over 1,000 are flagged as unlikely and counted in
  the statewide figures (medians and middle halves keep a few such values from pulling them). Two quality rules remain, each a
  switch: readings qualified as pumping or far below the usual winter level (each system's Water levels tab), and yearly values
  that jump more than 65 ft a year from both neighbours (the Summary; its **each well** switch draws every well's own values, and
  they show by themselves when no group line can be drawn). Unusual pumping years (over 5 times or under a fifth of the years
  around) count in every pumping change and period comparison and are flagged with ⚠. Nearby wells go out to 5 mi.
- **The top level is "Critical"** (was "emergency"): Watch / Warning / Critical, same values. Triggers, filters and links saved under
  the old name still work. The only "emergency" left is NMED's own name for an emergency-use source, shown as a well's availability.
- **One system at a time, several wells per chart:** selecting a system narrows the Systems tab, the Summary and their CSVs to it;
  **✕ Clear selection** brings back every system listed. The Water levels tab can add any number of other wells to the chart for
  comparison (the status stays with the chosen well).
- **Phones, comparing systems, "none" explained:** on phones every Data tab scrolls, and the Systems tab's list takes the full height
  (downloads and Your choices come after it). Each Pumping tab has **Compared with other systems**: tick any metered systems
  (nearest first, with a search box) to chart their yearly gallons per person per day or acre-feet beside this one, with a table
  and a CSV. A system shown as *none* now says which measured wells within the distance were left out and why.
- **One well, several records (Dec 1):** water-level records within 10 m whose recorded depths agree within 10% are one well
  (`merge_twins` in `tools/build_water_systems.py`; `TWIN_M`, `TWIN_DEPTH`): counted once, charted with every record's readings
  (same-day duplicates kept once), and named together on the chart-well line. 324 records were merged into 295 wells near the
  systems. Then `tools/merge_wells.py` (run by the build after the yearly levels) joins records of
  unknown depth whose yearly water levels agree (2+ years in common, median difference ≤ 1 ft, none over 5 ft) or whose names are the
  same, and records whose depth was filled in later: 21,300 → 20,967 wells (by depth 67, by water levels 253, by name 13); 657
  records now sit in 584 merged wells. Records whose recorded depths differ are never merged.
- **Wells listed under a system's ID (Dec 11):** NMBGMR records some network wells with the system's PWS ID as the alternate site ID
  (WL-0022 is listed under NM3552728, La Joya MDWCA). `tools/link_pws_ids.py` (run by the build after `merge_wells.py`, or alone)
  makes such a well the supply well when it is within 100 m of one of the system's supply wells. NMBGMR's and NMED's locations differ
  by 5 to 51 m for these, more than the 5 m place rule, and their depths can disagree (La Joya: 400 ft against 300 ft), so the other
  rules missed them. It matched 16 wells in 14 systems (Corona, El Creston, Estancia, Hillsboro, La Joya, La Lama, Madrid, Magdalena,
  Pendaries, Pie Town, Quemado, Reserve, Santa Clara, Sun Valley). Five wells listed under a system but 300 m or more from its supply
  wells (Pendaries WL-0054 to WL-0056, Questa QU-004, Truth or Consequences HS-002) stay nearby wells under the usual rules.
- **Welcome card (Dec 12):** opens each time the tool opens (how to use it, what a system's page holds, tips, help and data) until **Don't show this when the tool opens** is ticked (`swsWelcomeOff` in the browser's storage). **Show the
  welcome card** at the top of Help reopens it; unticking the box there brings it back at start-up.
- **Public Water Data Catalog datasets (Dec 11):** from the catalog of 16,186 public map layers (Cris Morton, Data Services, Sept 2026),
  the ones that bear on small water systems and drought, checked live. `tools/catalog_context.py` (run by the build after
  `cross_ids.py`, or alone) joins them by ID where the sources share one, by place where they don't: OSE water rights (All OSE Water
  Right Records, by each OSE record's POD number, on matched and candidate records: 4,296 rights; `D['wr']`, each record's `wr`),
  set beside metered pumping on the Pumping tab and in the next steps; OSE aquifer tests (37 supply wells); NMED inactive sources
  (1,191 in 477 systems, cross-referenced to water-level wells at the same spot and OSE numbers in their names); OSE Regional Water
  System Areas (water planning region, NMED Drinking Water Watch link); RCAC regionalization alliances; the Hermits Peak-Calf Canyon
  water systems; wildfire perimeters since 2000 (the catalog's NMED copy of NIFC has New Mexico fires only from 2019, so the years
  before come from NIFC's Interagency Fire Perimeter History; 47 systems have a source inside one); HUD colonias (87 systems); the CDC
  Social Vulnerability Index; OSE declared basins and water-right regulation areas; NMED Construction Programs Bureau projects and
  water infrastructure requests (matched by name and county only, a county name only to a county system; 156 systems). Live on the
  page: NDMC's Drought Impact Reporter and condition reports for the county (Drought tab), and four map layers (recent wildfire
  perimeters, colonias, declared basins, regulation areas). Left out after checking: OSE real-time meters (none on a supply well),
  NDMC's drought outlooks and USGS copies (not updated since 2020–2022), layers outside New Mexico or not about water supply.
- **Every ID cross-referenced (Dec 11):** `tools/cross_ids.py` (run by the build after `link_pws_ids.py`, or alone; it repeats until
  nothing changes) follows the IDs the sources share, in every direction, after the matches by place:
  NMBGMR's OSE well IDs both ways (a water-level well whose OSE number is a supply well's OSE record is that supply well, within 1 km;
  a supply well with no OSE record takes the one its water-level well names, so La Joya's WELL #1 now has RG-32310, owner La Joya
  MDWCA, 402 ft, metered); OSE numbers in NMED's own source names ("WELL #4 (H-787)"; the build now keeps NMED's local name as
  `local`); and the OSE Meter Harvester's well-to-OSE crosswalk (`../OSE_Meter_Harvester/well_pod_match/well_pod_crosswalk.csv`,
  when it is there: links by ID at high or medium confidence, by place and depth at high). `merge_wells.py` also merges NMBGMR records
  with the USGS site they name (138 wells; 3 pairs more than 1 km apart are left separate). OSE numbers are compared as OSE writes
  them, separators ignored (H-00685-S2 = H-00685-S-2); an ID not in OSE's list is never guessed (its file's records near the well are
  listed as candidates). Only an exact ID (NMBGMR's own, or the crosswalk's ID_EXACT or ID_TYPO) moves a water-level well already
  tied to a supply well by place. Dec 11 run: 60 water-level wells became a system's own supply well, 43 supply wells got their OSE
  record (22 via their water-level well, 21 from NMED's names), 5 wells moved to the right supply well (Quemado's WL-0017 and WL-0018
  were swapped), 23 IDs not in OSE's list and 3 disagreements are listed at the end of Well matches (CSV) (`D['id_review']`). Then
  `pumping_qc.py` was re-run with the harvest so the newly matched metered records have pumping (28 of 30).
- **Left panel (Dec 1):** the tabs are **Area Filter** (draw, county, HUC-10, your own boundary) and **Data Filters** (search and
  everything else). HUC-8 is set aside for now (hidden; the code stays). Boundary files: KML, KMZ, GeoJSON (also with a UTM or NM State
  Plane "crs"), shapefile (.zip, or .shp with .prj), CSV (lon/lat columns, grouped by an id/name/part column, or a WKT column), WKT
  and GPX; projected coordinates in Transverse Mercator (UTM, NM State Plane, from the .prj) are converted. The list's Wells column
  is now three: **Supply wells**, **OSE matched**, **Metered**.
- **Fixes:** the partial pumping year comes from the harvest date (`harvest_date`, written by `tools/pumping_qc.py`), not the
  browser's clock, so the half-harvested 2026 does not count as complete from 1 January; Level now is worked out again after
  "Use these for every system" or a trigger change (it stayed at "…"); **Save as file** now saves the starting triggers
  (`trigger_defaults`); Level now asks the API even when the data file's latest reading is old; an own well whose recorded depth
  is far from the supply well's is marked "own well, depth differs" (Chamita, Hillsboro, Placitas Trails, Cottonwood); the Summary's
  period comparison has the Warning band; Warning and Critical labels are readable in the dark theme; Help scrolls by keyboard;
  outlines that fail to load are tried again.
- **Not yet without limits:** the unconfirmed OSE records (5 per supply well) and the anomaly explanations (260 characters) in this
  data file still come from the Nov 10 build. The build scripts no longer cut them; the next run of
  `python tools\build_water_systems.py` (with the meter harvest) brings in all of them.

## Review fixes, Nov 30, 2026 (evening)

From the review in the project (`reference/review (Nov 30).md`):

- **Trend test:** the Mann-Kendall test now allows for neighbouring monthly readings being alike (`mkVarFactor` in `js/app.js`).
  Before, wells with no real trend passed p <= 0.1 in 28-77% of simulated cases (10% is correct); now 0-18% (about 10% at moderate autocorrelation), and a real decline at
  the 1 ft/yr watch rate is still found about 89% of the time. No status in the list changed. The list's *Level ft/yr* column and
  trend category are NMBGMR's own published figures and are not affected.
- **Few readings:** a Warning or Critical status from fewer than 12 readings (`THIN_N`) keeps its level but is marked "few readings" in
  the list, on the system page and in the export.
- **Level now shows its well:** a small note under each status says *own well* or *nearby N mi*; *depth ?* means none of the system's
  supply wells has a recorded depth, so the nearby well's depth could not be compared (nearby wells of any depth are offered then).
  The screening CSV has a new column `water_level_now_from`.
- **One chart-well rule** for the list, the CSV and the system page: an own well measured since the chosen year, else the best
  recent nearby well; an own well with no recent reading only when nothing recent is near.
- **Live readings** are read as `tools/build_levels.py` reads them: depth to water only, no empty values (an empty value is not 0 ft),
  and between -50 and 3,000 ft. The "current" cut-off uses the local date.
- **Offline helper (`sw.js`):** the app's own files fall back to the kept copy after 8 seconds on a weak signal. Live readings are
  never swapped for an old copy because the service is slow.
- **Gallons per person per day:** the Pumping tab also compares a system with the systems that have every supply well metered. The
  CSV has `gpcd_higher_than_pct_of_fully_metered_systems`. Low figures still stay in the all-systems comparison.

## Changes on Nov 30, 2026

The phone version (briefly a separate copy, "TDR Dashboard", in `Downloads\nm-small-water-systems-mobile`) is merged back in: one tool, one site, the phone layout at 900 px and less, installable on a phone. Its logic changes, made the same day:

- **Not significant:** a water level falling faster than a trigger rate whose trend fails the Mann-Kendall test (p > 0.1) now shows
  *not significant*, its own status between normal and watch, instead of Normal (Bluewater Lake, for one).
- **Triggers:** warning added at 2 ft/yr and within 10% of the bottom; watch for the bottom moved from 10% to 20%. **Use these for
  every system** on any system's trigger table sets the starting values for all systems; they are saved with Your choices.
- **Well depths:** `tools/fill_wl_depths.py` fills 716 of the 3,679 missing depths of water-level wells. Wells still without a depth
  don't count as monitoring unless **Count nearby wells of unknown depth** is on; they stay on the map (hollow triangles) and in the
  chart list.
- **Geologic units:** `tools/fill_geology.py` adds each well's unit from NMBGMR and USGS records. A nearby well of similar depth in a
  different unit doesn't count; one in the same unit, group or family (`data/unit-families.js`, now basin fill) still needs a
  similar depth.
- **Pumping:** the comparison of two periods counts every metered system with figures in both (each meter averaged over its
  years); the per-system change falls back to that when no full run exists; **Pumping compared with the state** (Summary) and
  **Compared with the state** (each Pumping tab) give the statewide median and middle half, and where each system falls.
  The implausibly-high check is now over 1,000 gallons per person per day (was 500).
- **Touch screens:** hover notes show in a bubble on a tap (or press and hold on a button or row). The theme button is an icon.
- **Contrast:** grey, orange and blue text darkened slightly to pass WCAG AA.

## Where the data comes from

**Geologic units (Nov 30, 2026):** a nearby well stands in for a system's supply wells only if it taps the same aquifer.
`tools/fill_geology.py` adds the geologic unit where NMBGMR (FormationZone, 5,155 wells) or USGS (aquifer_code) records it: 8,791 of
the 12,578 water-level wells, and 126 supply wells (85 through a water-level well at the supply well, 41 through the NMBGMR record of
its OSE well). Units are USGS geologic-unit codes, compared on their four letters (agencies use different age digits for the same
unit), with formations named "... of X Group" counted with X Group, and families of units counted as one in `data/unit-families.js`
(now basin fill: Santa Fe Group, Tesuque, Chamita, Quaternary-Tertiary basin fill, alluvium, bolson, pediment and terrace deposits).
Where both are known, a nearby well in a different unit doesn't count, even at a similar depth; a well in the same unit still needs
a similar depth (the user's rule, Nov 30: units only rule wells out, never in). Of the small community systems, 44 have a
supply-well unit. The switch is **Match by
geologic unit where it's recorded** in Filters (on).

**Well depths (Nov 30, 2026):** depth is what decides whether a nearby well is "of a similar depth" (the stand-in for the same
aquifer). The NM Unified Water Data API has no depth for 3,679 of the 12,578 water-level wells. `tools/fill_wl_depths.py` looks in
five other places, in this order: NMBGMR's well records (All Projects and the Collaborative Water Level Network, by point ID), the
same API's water-quality summaries, USGS site records (USGS Water Data API; ST2 wells named by their USGS site number too), the OSE
record whose ID NMBGMR gives, and OSE records at the same spot (within 5 m, then within 30 m since many sites are located only to the
nearest second), the last two only when every OSE record that close agrees on the depth. That found 716 (USGS 447, OSE within 30 m 205,
OSE within 5 m 55, OSE by ID 7, NMBGMR 2); 2,963 still have none in any source, mostly USGS sites without a depth on file and county
and city monitoring wells. The page names where each filled depth came from.

Built into `data/water-systems.js` (rebuild after each OSE meter harvest):

- **NMED Drinking Water Bureau sources:** every public water system in NMED's active source layers (1,027 systems, all types and
  sizes), with their supply wells and springs (NMED calls them sources), population, storage and well depth. The list starts with the project's scope: community
  systems of up to 3,300 people. That limit is EPA's *very small* (25–500) and *small* (501–3,300) size classes, which NMED's annual
  compliance report uses; the proposal cites that report. **All systems** widens the list, and the size and type lists narrow it.
  **Only mutual domestic and water users associations** picks those out by name (MDWCA, MDWA, WUA, Water Users Association, Mutual
  Domestic, Domestic Water Consumers; 213 of the 486 small community systems). It is a subset of the small community systems, so it
  is a filter rather than a network tab. A switch in the map legend draws every system as a layer you can click.
- **OSE Waters-to-Wells well records:** owner, use, depth, screens and whether the record is located by PLSS section. Each supply well
  gets an OSE record when one is within 5 m, or within 250 m when the OSE owner names the system **and** the well depths agree
  (within 5 ft or 5%). Other records nearby are kept as unconfirmed candidates, which can be accepted or rejected on the page.
- **OSE meter harvest** (`OSE_Meter_Harvester/OSE_statewide`): metered pumping by OSE accounting year (diversion meters only), the
  harvester's meter-reading screening (`anomalies.csv`, `readings.csv`, `meters.csv`), and screen intervals.
- **County and HUC-10 boundaries** (Esri, USGS Watershed Boundary Dataset): the county and watershed each system sits in.
  On the page, HUC-8 subbasins and HUC-10 watersheds are also map layers, read live from the USGS Watershed Boundary Dataset
  (`wbd/MapServer` layers 4 and 5, every unit touching New Mexico, simplified to about 100 m) and cut at the state line.
- **OSE service-area outlines** and the **NMBGMR Collaborative Water Level Network**. The network's OSE well IDs link a supply well's OSE
  record to its water-level readings.
- **NM Unified Water Data API (Weaver)** and **NMBGMR's own database (Ocotillo):** every well with water-level readings within 5 miles
  of a system, with its record dates and trend. Weaver integrates Ocotillo and runs behind it, so NMBGMR wells Weaver does not yet hold
  are taken from Ocotillo (only those whose manual water levels Ocotillo can serve). Ocotillo's `manual_waterlevels` is an EDR
  collection: it answers `/locations`, not `/items`; its other collections page at 1,000 rows.
- **Pumping by owner:** besides the OSE record matched to each supply well, every metered OSE record whose owner names the system is
  counted (`assign_pods_by_owner`); a record two systems fit equally well is left for review.
- **Yearly water levels** (`data/levels-annual.js`, `tools/build_levels.py`): the same wells' readings, read in bulk. Readings
  qualified as pumping or affected are left out, and so are readings that jump from the well's own record and readings more
  than 25 ft (and 4 robust SDs) below the well's usual Nov–Feb winter level, the same rules as the page and the other NM water
  apps (`nm_water_methods.py`). Artesian (negative) depths are kept. What is left is reduced to one value per well per water
  year (Oct–Sep): the median of its monthly means. This is the
  history behind the Summary tab, so it never has to be current. Rebuilding it adds the latest years. The file records which
  `water-systems.js` it was built for, and the page and `check_data.py` refuse a mismatched one.

Fetched live when the page is used:

- Each water-level well's readings, from the NM Unified Water Data API and, for NMBGMR wells, NMBGMR's own database, merged (a
  reading held by both counts once): when you open a well, and a few at a time for the list's
  **Level now** column.
- This week's U.S. Drought Monitor map, and PRISM precipitation (RCC-ACIS).

None of these need updating. The weekly Drought Monitor history (`data/usdm.js`) updates itself; see "The Drought Monitor
history" below.

### Pumping data checks

OSE's meter records have errors: negative corrections booked in the wrong year, readings that went backwards booked as rollovers,
keying errors. One Fort Sumner well's 2024 total in OSE's year table is −2,810,058 AF. So:

- `tools/pumping_qc.py` takes the OSE Meter Harvester's screening (`pod_explorer.py`, the same as in the Water Use vs. Aquifer
  Conditions Explorer) and gives each matched OSE record its yearly totals two ways: **as reported** (OSE's Year/Amount table) and
  **cleaned** (that year's readings summed without the readings flagged as bad for totals: negative entries, false rollovers, spikes,
  implausible rates). The page uses the cleaned totals and keeps OSE's figure for comparison.
- Each record's significant anomalies (type, year, amount, the harvester's explanation) go into the data file; minor ones are counted.
- The page adds checks on each system's totals: a last metered year more than 3 years ago; gallons per person per day below 20 or
  above 1,000; a latest year left out when a meter that reported the year before has no figure; and unusual years, more than 5 times
  or less than a fifth of the system's usual total in the four years either side (often a missed or doubled reading the meter
  screening could not see). Every year stays in the chart and the tables; flags only mark them.
- The pumping change keeps as much of the record as stays comparable: the latest three years against the three before; failing
  that, two against two; ending in the latest year or the one before. Only the meters that reported in every one of those years
  count; an unusual year inside counts and is flagged (since Nov 30, late). This gives a change for 100 of the 132 metered small community systems (86 with the
  earlier rule of six years on every meter), with none beyond ±200%.
- ⚠ marks systems and years with something to check. The Pumping tab lists every check and flagged reading; **Pumping checks (CSV)**
  lists them for every system listed. The rules are in Help.

### Why the OSE match is 5 m, or 250 m with owner and depth

Every small community supply well was paired with each OSE record within 500 m. The table shows how often the OSE owner and well depth
agree with NMED's at each distance:

| Distance apart | Owner and depth both agree | Neither agrees |
|---|---|---|
| 0–5 m | 48% | 6% |
| 50–100 m | 15% | 60% |
| 250–500 m | 1% | 88% |

Half of the pairs where both agree are more than 70 m apart. Many OSE records are located only by PLSS section. Distance alone past
about 25 m mostly finds other wells. To use a strict 5 m rule, set `MATCH_M` and `CONFIRM_M` to 5 at the top of the script.

## Updating the data

Nothing needs regular updating. After an OSE meter harvest (`update_explorer.bat` in `OSE_Meter_Harvester`), run from this folder:

```
python tools/pumping_qc.py                             # just the pumping and its checks, from ../OSE_Meter_Harvester/OSE_statewide
python tools/build_water_systems.py                    # or everything: systems, matches, wells, areas, pumping, well depths
python tools/fill_wl_depths.py                         # just the missing depths of water-level wells (a few minutes; any time)
python tools/fill_geology.py                           # just the geologic units of the wells (a few minutes; any time)
python tools/build_water_systems.py --harvest PATH --out data/water-systems.js --max-pop 3300   # optional: leave out larger systems
python tools/check_data.py                             # then check the files before uploading
```

They need only Python's standard library; the full build takes a few minutes. The data file is about 6 MB; the build warns over 15 MB,
the upper limit for the site. The full build stops without writing the file when one of its sources fails or a count drops by more
than 15% from the last build (`--force` writes it anyway), so a bad day at one of the services cannot publish a damaged file. The NMED, OSE, NMBGMR and NM Unified Water Data API services it
reads are all public. The meter harvest itself has to run on your own computer, because the State Engineer's site blocks cloud servers.

### The Drought Monitor history

`data/usdm.js` holds the U.S. Drought Monitor's weekly history since 2000 for New Mexico, each county and the HUC-10s the systems
sit in (the Drought Monitor card on the Drought tab, the drought weeks shaded on the hydrograph, and the Drought Monitor line in the
status). `.github/workflows/drought.yml` runs `python tools/build_drought.py` on GitHub once a week, every Friday at 11:37 am
Mountain (12:37 pm in summer; the day after the Drought Monitor's Thursday release), and commits the file (and its new `?v=` in `index.html`) only when there is a new week.
Nothing to do by hand. To run it now: the repository's **Actions** tab, **Drought Monitor weekly update**, **Run workflow**. If
GitHub ever pauses the schedule (it does after 60 days without activity in a repository), the same page has an **Enable workflow**
button.

The state and county figures come from the Drought Monitor's statistics service, fetched whole on every run. It has no watershed
figures, so for each new week the script lays the Drought Monitor map over each HUC-10's New Mexico part (USGS Watershed Boundary
Dataset, cut to the state) and measures the share in each category; earlier weeks are kept. On weeks both have, this agrees with the
Drought vs Groundwater dashboard's figures (where the HUC-10 history up to 2026-10-27 came from) within 0.3 points for most
watersheds and about 4 points for all. To run it yourself: `pip install shapely pyproj`, then `python tools/build_drought.py`.

## The page

Laid out like the NMOSE POD Explorer: the left panel chooses the systems, the map is in the middle, the right panel shows the data.

- **Left, Area & search:** one area at a time: a county, HUC-8 subbasin or HUC-10 watershed (matched by where the system's supply
  wells are, using the county and HUC-10 the build script placed each system in), an area drawn on the map, or an uploaded GeoJSON or
  KML boundary; plus a text search. County and HUC-8 outlines can be shown here.
- **Left, Filters:** network (Small community, All systems, **Thornburg Monitoring**), mutual domestic and water users
  associations, size, type, NMED office, metered pumping (including "with checks to make"), candidates, the monitoring rule (distance,
  year, depth: a nearby well counts only within 30% of a supply well's depth, 0 = any depth; and **Count nearby wells of unknown
  depth**, off by default, see below) with check boxes for each monitoring class, this week's Drought Monitor category, and the water level now. Each check box
  shows how many systems it would add.
- **Data:** **Systems** (the list, sortable, with the CSVs and your choices), **Summary** (below), then **Overview** (facts and supply wells), **Water
  levels** (hydrograph, status and triggers), **Precipitation** (precipitation, the drought indicator and the comparison with the water
  level) and **Pumping** (with its data checks) for the selected system. Print summary prints all four.
- **Summary** covers the systems listed, which is all of New Mexico unless an area or filters are chosen. It has four parts:
  - The systems by county, HUC-8, NMED office, size, type or supply-well depth: people, monitoring, Level now, this week's drought
    and metered pumping.
  - Water levels over time by well-depth group (less than 100, 100–300, 300–600 and 600+ ft by default, editable). Depth stands in
    for the aquifer a well draws on, so shallow and deep wells are not mixed. Each group is fitted by median polish, as in the
    Drought vs Groundwater Level Dashboard's matched-wells method.
  - Two periods compared, well by well. This gives the share of wells falling faster than the watch and critical rates. Pumping
    in the same periods counts every metered system with a figure in both: each meter is averaged over the years it has (the partial
    year left out; unusual years count, flagged), systems with gaps are marked "partial", and systems with figures in only one period are counted and
    listed in the CSV, not dropped. **Only complete records** narrows it to systems reporting every year on every meter.
  - **Pumping compared with the state:** for each group of the systems listed, the median and middle half of gallons per
    person per day, the pumping change and the latest year's acre-feet, against all metered small and very small community
    systems in New Mexico (statewide, whatever is chosen).
  - Metered pumping by year, optionally limited to systems that reported every year.

  Every part has a CSV.
- **Resets:** **Reset area & filters** (foot of the left panel), **Reset map** (by the basemap: layers, basemap and view) and
  **Reset all** (top bar: both, plus panel sizes). None of them touches your candidates, matches, intake depths or triggers.
- **Compared with the state** (each system's Pumping tab): where the system's gallons per person per day, pumping change and
  latest year's acre-feet fall among all metered small and very small community systems in New Mexico, and among its own EPA size
  class: median, middle half, and "higher than x% of them", with a strip for each. Every figure counts; under 20 or over 1,000
  gallons per person per day is flagged as unlikely. The screening CSV carries the two ranks.
- **Level now** in the list is each listed system's water-level status at its default chart well with its own triggers, worked out
  live a few systems at a time.
- **Precipitation comparison:** the best of 15 periods is tested against 300 tries with the years of precipitation shuffled; a link
  is reported only when a match as strong came up in 5% of the tries or fewer (otherwise "could be chance").
- Both panels resize from their inner edge and hide with ‹ / ›. The link (Copy link) carries the system, a county or watershed area,
  and the filters; drawn and uploaded areas are remembered in the browser only.
- **Phones and narrow tablets** (900 px wide or less): one view at a time, chosen in a bar at the bottom: **Choose** (area and
  filters), **Map** and **Data** (the list, the Summary and the system's tabs). Tapping a system on the map selects it and shows its
  name at the foot of the map with **Details**; tapping a well charts it. Copy link and Reset all are under ⋯ in the top bar. The tabs
  scroll sideways, the list keeps the system names in place while its other columns scroll, and text boxes use 16 px text so phones
  don't zoom in on them. Between 901 and 1,280 px the panels start narrower so the map keeps some room. Wider screens are unchanged.
  On touch screens the hover notes (the `title` text on cells and buttons) show in a bubble: tap a value, label or heading, or press
  and hold a button or a row.
- **Installing on a phone:** from the published site, *Add to Home Screen* (iPhone or iPad: Safari › Share) or *Install app*
  (Android: Chrome › ⋮). It opens full screen with its own icon, named "SWS Drought" (`manifest.webmanifest`, `icons/`). `sw.js`,
  the offline helper, always fetches fresh files and readings first and keeps the last copy for when the signal drops; nothing in
  it needs updating. It works only on the https site, not from disk.

### Thornburg Monitoring

`data/thornburg-network.js` lists the network's systems by PWS ID. It is empty until systems are added; the tab then lists them like
the other networks. The build scripts do not touch this file. After editing it, change its `?v=` in `index.html`.

## Terms and map symbols

The page uses these words the same way everywhere (list, map, system page, CSVs, Help):

| Term | Meaning |
|---|---|
| Supply well | A well, spring or surface-water intake that supplies the system (NMED's "source") |
| OSE well record | The State Engineer's Waters-to-Wells record matched to a supply well: owner, depth, screen, meter readings |
| Nearby well | A well with water-level readings near the system that is not one of its supply wells |
| Monitoring | Per system: **supply well** (one of its supply wells has a reading in or after the chosen year), **nearby only** (only a nearby well within the chosen distance does), **none** |
| Chart well | The well a system's page charts: an own supply well measured since the chosen year, else the best recent nearby well that counts (same unit and similar depth, then similar depth, then any) |
| Depth unknown | A water-level well with no depth in any source; it doesn't count as monitoring unless *Count nearby wells of unknown depth* is on, but stays on the map (hollow triangle) and in the chart list |
| Not significant | The water is falling faster than a trigger rate, but the Mann-Kendall test (which allows for neighbouring readings being alike) can't tell the trend from scatter in the readings (p > 0.1) |

Map: circles are systems (dark blue = supply well monitored, light blue = nearby only, purple = none; size = people served; white =
another system not in the list). For the selected system, diamonds are its supply wells (blue = has water-level readings, white =
none), light-blue triangles are nearby wells (hollow: depth unknown, not counted), a black ring marks the chart well, plus its OSE service area and a dashed circle at the
chosen distance around each supply well. Blues and purple were chosen so they don't clash with the yellow-to-red of the status levels
and the Drought Monitor.

## Things to know

- **Candidates:** "Add to candidates" on a system's page marks it for the project's shortlist (★ in the list). The deck plans
  10 candidates by October 2026. "Only candidates" lists them, and the screening CSV has a candidate column. The printed summary
  can serve as the data review for the system's operator.
- The NMBGMR layers on the August 2026 map are not in this tool, because they come from NMBGMR's internal database: public water
  systems in the database, and those NMBGMR has been in contact with. An export of their PWS IDs could be added as a layer.

- Choices made on the page (candidates, accepted or rejected OSE records, pump intake depths, triggers) are kept in that browser.
  To share them: **Save as file** at the foot of the Systems tab, put the file in `data/` as `project-decisions.js`, change its `?v=`
  in `index.html`, and upload both. Everyone's page takes the file's decisions in once (and again whenever it changes); later changes
  in a browser stay that browser's own. **Load a file** takes in a file someone sent. Filters and the selected system stay per browser.
- Pumping counts only the supply wells with a matched, metered OSE record. Systems with unmatched or unmetered supply wells pump more than shown.
- Triggers (the proposal sets no numbers; starting values from the project lead, Nov 2026, to be set with each system's operator):
  - **Water-level trend** over the last 10 years of readings (Theil-Sen, with a Mann-Kendall test, p <= 0.1): watch when falling
    faster than 1 ft/yr, warning faster than 2 ft/yr, critical faster than 5 ft/yr. A trend past a limit that fails the test is **not
    significant**, its own status between normal and watch, never "normal": the decline may be real, but the readings can't confirm it.
    (Changed Nov 30, 2026. Until then a failed test gave Normal; the desktop tool still does.)
  - **Close to the bottom** (supply wells only): watch when the water is within 20% of the well's total depth from the bottom,
    warning within 10%, critical within 5%. Total depth from the OSE well record, else NMED, else the water-level well; a pump intake depth replaces it
    when one is entered. Nothing is guessed.
  - The status is the more severe of the two. The time-of-year range on the chart is context only.
  - **Changing them:** for one system, type into its trigger table (Water levels tab); its own values show outlined, and **Back
    to the starting values** drops them. For every system, set the table and tap **Use these for every system**. The starting values
    are kept in the browser and saved with **Save as file** as `trigger_defaults` in `project-decisions.js`, so uploading that file
    gives everyone the same ones. The values in the code (`TRIG_DEFAULT` in `js/app.js`) apply until then. (Nov 30, 2026: warning
    set at 2 ft/yr and 10%, watch for the bottom moved from 10% to 20%.)
- Every file link in `index.html` carries `?v=`, and the build scripts update it for the data files. Browsers and GitHub Pages then
  fetch the new file instead of a cached one. When `js/app.js` or `css/style.css` changes, change their `?v=` too.
- A link with `#<PWS ID>` (for example `index.html#NM3510333`) opens that system.
