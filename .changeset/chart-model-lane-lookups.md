---
'@be-music/chart-model': patch
---

Resolving a chart's notes no longer lists each place of a lane, tests channels with regular expressions or walks the chart's events again for the play mode and the foot pedal, so `resolveChart(…).notes` takes about a third less time on a small chart and as long as before those checks were added.
