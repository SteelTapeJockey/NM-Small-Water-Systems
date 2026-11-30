/* Geologic units that count as ONE aquifer when the page matches nearby wells to a system's supply wells.
   Edit by hand: each family is a name and the units in it, written as the four letters of the USGS geologic-unit code
   (112SNTF -> SNTF; the age digits are left off because agencies use different ones for the same unit).
   Formations named "... of X Group" in the USGS list already count with X Group; they don't need listing here.
   After editing, change the ?v= after unit-families.js in index.html and upload both files.

   Basin fill (set Nov 30, 2026): the Santa Fe Group, its formations recorded under their own codes, Quaternary-Tertiary basin
   fill, and the alluvium, bolson, pediment and terrace deposits on top of it, recorded differently by different agencies. */
(window.SWS_DATA = window.SWS_DATA || {})["unit_families"] = [
  {name: "Basin fill (Santa Fe Group, basin fill, alluvium)", units: ["SNTF", "TSUQ", "CHMT", "QTBF", "AVMB", "ALVM", "PTOD"]}
];
