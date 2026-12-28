---
'@be-music/chart-model': patch
---

`resolveChartPlayVariant` counts invisible notes (`3x` / `4x`) when it tells a 5, 7, 10 and 14 KEY chart apart, as LR2 and beatoraja do, so a chart with invisible notes on the 2P side is a 10 or 14 KEY chart. They speak against 9 KEY but never make a chart 9, 24 or 48 KEY, and mines still never count. A chart whose key mode changes by this has a new play and chart fingerprint. A chart whose `#RANDOM` branches choose the mode has a new chart fingerprint only if its invisible notes tell the mode something its notes outside control flow do not (`lanes.invisibleLanes`); every other fingerprint stays the same.
