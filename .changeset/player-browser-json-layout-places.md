---
'@be-music/player-browser': minor
---

Fix the LR2 placement of NONSTOP courses. LR2 takes the first note from the order of the lines in the chart file, but the browser had dropped that order and used the first note in time. About a tenth of BMS charts have another first note in LR2, and a stage with such a chart now starts where LR2 starts it.

Fix the fingerprint of a bmson chart in the song list when its measures are not all 4/4. It could differ from the one in the chart's replays, so they were not found.

Take charts in the new places of Be-Music JSON. A custom skin finds the long-note mode in `chart.metadata.lnMode`, and the SCROLL, SPEED and EXRANK tables in `chart.resources`.
