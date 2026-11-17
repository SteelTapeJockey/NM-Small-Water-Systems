# NM Small Water Systems Drought Tool

A map-and-table tool for the project *Enhancing drought resilience of small community drinking water systems in New Mexico*
(NMBGMR, 2026–27). It shows which small and very small community water systems (mutual domestic associations by default) have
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
| `data/water-systems.js` | Systems, their sources and OSE records, metered pumping, and the water-level wells at and around each system | yes |
| `tools/build_water_systems.py` | Rebuilds `data/water-systems.js` | no |

The data file is a script rather than `.json` so the page also works when opened straight from disk.

## Where the data comes from

Built into `data/water-systems.js` (rebuild after each OSE meter harvest):

- **NMED Drinking Water Bureau sources:** every public water system in NMED's active source layers (1,027 systems, all types and
  sizes), with their wells and springs, population, storage and well depth. The list starts with the project's scope: community
  systems of up to 3,300 people. That limit is EPA's *very small* (25–500) and *small* (501–3,300) size classes, which NMED's annual
  compliance report uses; the proposal cites that report. **Small community** and **All systems** widen the list, and the size and
  type lists narrow it. A switch in the map legend draws every system as a layer you can click.
- **OSE Waters-to-Wells well records:** owner, use, depth, screens and whether the record is located by PLSS section. Each NMED source
  gets its own OSE record when one is within 5 m, or within 250 m when the OSE owner names the system **and** the well depths agree
  (within 5 ft or 5%). Other records nearby are kept as unconfirmed candidates, which can be accepted or rejected on the page.
- **OSE meter harvest** (`OSE_Meter_Harvester/OSE_statewide`): metered pumping by OSE accounting year (diversion meters only), and
  screen intervals.
- **OSE service-area outlines** and the **NMBGMR Collaborative Water Level Network**. The network's OSE well IDs link a source's OSE
  record to its water-level well.
- **NM Unified Water Data API:** every water-level well within 5 miles of a system, with its record dates and trend.

Fetched live when the page is used:

- Each water-level well's readings, from the NM Unified Water Data API, when you open the well.
- This week's U.S. Drought Monitor map.

### Why the OSE match is 5 m, or 250 m with owner and depth

Every small community source was paired with each OSE record within 500 m. The table shows how often the OSE owner and well depth
agree with NMED's at each distance:

| Distance apart | Owner and depth both agree | Neither agrees |
|---|---|---|
| 0–5 m | 48% | 6% |
| 50–100 m | 15% | 60% |
| 250–500 m | 1% | 88% |

Half of the pairs where both agree are more than 70 m apart. Many OSE records are located only by PLSS section. Distance alone past
about 25 m mostly finds other wells. To use a strict 5 m rule, set `MATCH_M` and `CONFIRM_M` to 5 at the top of the script.

## Updating the data

After the OSE meter harvest has run (`update_explorer.bat` in `OSE_Meter_Harvester`), run this from this folder:

```
python tools/build_water_systems.py                    # reads ../OSE_Meter_Harvester/OSE_statewide, writes data/water-systems.js
python tools/build_water_systems.py --harvest PATH --out data/water-systems.js --max-pop 3300   # optional: leave out larger systems
```

It needs only Python's standard library and takes about a minute. The data file is about 5 MB. The script warns if it goes over 15 MB, the upper limit for the site. The NMED, OSE, NMBGMR and NM Unified Water Data API services it
reads are all public. The meter harvest itself has to run on your own computer, because the State Engineer's site blocks cloud servers.

## Things to know

- **Candidates:** "Add to candidates" on a system's page marks it for the project's shortlist (★ in the list). The deck plans
  10 candidates by October 2026. "Only candidates" lists them, and the screening CSV has a candidate column. The printed summary
  can serve as the data review for the system's operator.
- The NMBGMR layers on the August 2026 map are not in this tool, because they come from NMBGMR's internal database: public water
  systems in the database, and those NMBGMR has been in contact with. An export of their PWS IDs could be added as a layer.

- Choices made on the page are kept in that browser only: accepted or rejected OSE records, pump intake depths, triggers, filters and the
  selected system. **Well matches (CSV)** exports the matches.
- Pumping counts only the sources with a matched, metered OSE record. Systems with unmatched or unmetered sources pump more than shown.
- Trigger values are starting points, to be set with each system's operator. The page's Help explains every rule.
- No pump depth is guessed. Until a pump intake depth is entered for a well, "water above the pump" uses the bottom of the screen (OSE
  well log), else the bottom of the well, and the page labels it that way.
- Every file link in `index.html` carries `?v=`, and the build scripts update it for the data files. Browsers and GitHub Pages then
  fetch the new file instead of a cached one. When `js/app.js` or `css/style.css` changes, change their `?v=` too.
- A link with `#<PWS ID>` (for example `index.html#NM3510333`) opens that system.
