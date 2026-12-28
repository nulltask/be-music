---
'@be-music/player-skin-sdk': patch
---

Show the facts of a chart that a catalog such as the Be-Music Registry lists, before the chart itself is read: `resolveChartRowFacts` formats the note count, length and BPM the catalog gives (`LibraryChart.catalogStats`), with a dash for one it does not give, and `formatPlayVariantLabel` names the play variant its loader recorded (`resolveLibraryChartPlayVariant`).
