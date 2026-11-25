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
| `data/water-systems.js` | Systems, their supply wells and OSE records, metered pumping, and the wells with water-level readings at and around each system | yes |
| `data/thornburg-network.js` | The Thornburg Monitoring network: PWS IDs of the project's own monitored systems (edited by hand; empty for now) | yes |
| `data/project-decisions.js` | Shared decisions: candidates, well matches, pump intake depths and triggers, saved from the page (empty until someone saves theirs) | yes |
| `tools/build_water_systems.py` | Rebuilds `data/water-systems.js` (runs the two scripts below too) | no |
| `tools/pumping_qc.py` | Metered pumping with the OSE Meter Harvester's meter screening; also runs on its own after a new harvest | no |
| `tools/build_areas.py` | Places each system in a county and a HUC-10 watershed | no |
| `tools/check_data.py` | Checks the files before uploading | no |
| `data/usdm.js`, `tools/build_drought.py` | The Drought Monitor history and its build script: switched off, kept to turn back on | no |

The data file is a script rather than `.json` so the page also works when opened straight from disk.

## Where the data comes from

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
- **OSE service-area outlines** and the **NMBGMR Collaborative Water Level Network**. The network's OSE well IDs link a supply well's OSE
  record to its water-level readings.
- **NM Unified Water Data API:** every well with water-level readings within 5 miles of a system, with its record dates and trend.

Fetched live when the page is used:

- Each water-level well's readings, from the NM Unified Water Data API: when you open a well, and a few at a time for the list's
  **Level now** column.
- This week's U.S. Drought Monitor map, and PRISM precipitation (RCC-ACIS).

None of these need updating. The weekly Drought Monitor history is switched off because it needs updating every week; see
"Switching the Drought Monitor history back on" below.

### Pumping data checks

OSE's meter records have errors: negative corrections booked in the wrong year, readings that went backwards booked as rollovers,
keying errors. One Fort Sumner well's 2024 total in OSE's year table is −2,810,058 AF. So:

- `tools/pumping_qc.py` takes the OSE Meter Harvester's screening (`pod_explorer.py`, the same as in the Water Use vs. Aquifer
  Conditions Explorer) and gives each matched OSE record its yearly totals two ways: **as reported** (OSE's Year/Amount table) and
  **cleaned** (that year's readings summed without the readings flagged as bad for totals: negative entries, false rollovers, spikes,
  implausible rates). The page uses the cleaned totals and keeps OSE's figure for comparison.
- Each record's significant anomalies (type, year, amount, the harvester's explanation) go into the data file; minor ones are counted.
- The page adds checks on each system's totals: a last metered year more than 3 years ago; gallons per person per day below 20 or
  above 500; a latest year left out when a meter that reported the year before has no figure; and unusual years, more than 5 times
  or less than a fifth of the system's usual total in the four years either side (often a missed or doubled reading the meter
  screening could not see). Every year stays in the chart and the tables; flags only mark them.
- The pumping change keeps as much of the record as stays comparable: the latest three years against the three before; failing
  that, two against two; ending in the latest year or the one before. Only the meters that reported in every one of those years
  count, and no unusual year may fall inside. This gives a change for 100 of the 132 metered small community systems (86 with the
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
python tools/build_water_systems.py                    # or everything: systems, matches, wells, areas, pumping
python tools/build_water_systems.py --harvest PATH --out data/water-systems.js --max-pop 3300   # optional: leave out larger systems
python tools/check_data.py                             # then check the files before uploading
```

They need only Python's standard library; the full build takes a few minutes. The data file is about 6 MB; the build warns over 15 MB,
the upper limit for the site. The full build stops without writing the file when one of its sources fails or a count drops by more
than 15% from the last build (`--force` writes it anyway), so a bad day at one of the services cannot publish a damaged file. The NMED, OSE, NMBGMR and NM Unified Water Data API services it
reads are all public. The meter harvest itself has to run on your own computer, because the State Engineer's site blocks cloud servers.

### Switching the Drought Monitor history back on

The weekly Drought Monitor history (a Drought Monitor card on the Drought tab, the drought weeks shaded on the hydrograph, and a
Drought Monitor line in the status) is switched off, not deleted, because it needs updating every week. Its code is still in
`js/app.js`, its data file `data/usdm.js` (weeks to 2026-10-27) and its build script `tools/build_drought.py` are still here. To turn
it back on: refresh the Drought vs Groundwater dashboard's figures (its `refresh_usdm.py` and `refresh_usdm_huc10.py`), run
`python tools/build_drought.py`, and uncomment the two script lines for pako and `data/usdm.js` in `index.html`.

## The page

Laid out like the NMOSE POD Explorer: the left panel chooses the systems, the map is in the middle, the right panel shows the data.

- **Left, Area & search:** one area at a time: a county, HUC-8 subbasin or HUC-10 watershed (matched by where the system's supply
  wells are, using the county and HUC-10 the build script placed each system in), an area drawn on the map, or an uploaded GeoJSON or
  KML boundary; plus a text search. County and HUC-8 outlines can be shown here.
- **Left, Filters:** network (Small community, All systems, **Thornburg Monitoring**), mutual domestic and water users
  associations, size, type, NMED office, metered pumping (including "with checks to make"), candidates, the monitoring rule (distance
  and year) with check boxes for each monitoring class, this week's Drought Monitor category, and the water level now. Each check box
  shows how many systems it would add.
- **Right:** **Systems** (the list, sortable, with the CSVs and your choices), then **Overview** (facts and supply wells), **Water
  levels** (hydrograph, status and triggers), **Precipitation** (precipitation, the drought indicator and the comparison with the water
  level) and **Pumping** (with its data checks) for the selected system. Print summary prints all four.
- **Level now** in the list is each listed system's water-level status at its default chart well with its own triggers, worked out
  live a few systems at a time.
- **Precipitation comparison:** the best of 15 periods is tested against 300 tries with the years of precipitation shuffled; a link
  is reported only when a match as strong came up in 5% of the tries or fewer (otherwise "could be chance").
- Both panels resize from their inner edge and hide with ‹ / ›. The link (Copy link) carries the system, a county or watershed area,
  and the filters; drawn and uploaded areas are remembered in the browser only.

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
| Chart well | The well a system's page charts: a monitored supply well, else the nearest nearby well |

Map: circles are systems (dark blue = supply well monitored, light blue = nearby only, purple = none; size = people served; white =
another system not in the list). For the selected system, diamonds are its supply wells (blue = has water-level readings, white =
none), light-blue triangles are nearby wells, a black ring marks the chart well, plus its OSE service area and a dashed circle at the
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
- Trigger values are starting points, to be set with each system's operator. The page's Help explains every rule.
- No pump depth is guessed. Until a pump intake depth is entered for a well, "water above the pump" uses the bottom of the screen (OSE
  well log), else the bottom of the well, and the page labels it that way.
- Every file link in `index.html` carries `?v=`, and the build scripts update it for the data files. Browsers and GitHub Pages then
  fetch the new file instead of a cached one. When `js/app.js` or `css/style.css` changes, change their `?v=` too.
- A link with `#<PWS ID>` (for example `index.html#NM3510333`) opens that system.
