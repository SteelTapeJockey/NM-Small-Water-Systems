/* The Thornburg Monitoring network: the systems monitored by the drought-resilience project (NMBGMR, 2026-27).
   It appears as its own tab, "Thornburg Monitoring", beside Mutual domestic, Small community and All systems.

   To add a system, put its PWS ID (as in the list, for example "NM3510333") in the systems list, with an optional note:
       systems: [
         {pws: "NM3510333", note: "telemetry installed 2027-03"},
         {pws: "NM3555008"}
       ]
   Save the file, upload it to the site with the others, and change its ?v= in index.html so browsers fetch the new copy.
   This file is not touched by the build scripts. */
(window.SWS_DATA = window.SWS_DATA || {})["thornburg"] = {
  name: "Thornburg Monitoring",
  systems: [
  ]
};
