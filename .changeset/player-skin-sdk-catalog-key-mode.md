---
'@be-music/player-skin-sdk': patch
---

Fix Registry charts showing as 5 KEYS on the select screen before they were read: `formatPlayVariantLabel` now takes the play variant a loader recorded (`resolveLibraryChartPlayVariant`), as the catalog's mode for a catalog row, instead of resolving it again from the chart's events, which a catalog row does not have yet.
