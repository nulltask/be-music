---
'@be-music/chart-model': minor
---

`resolveChartMainBPM` no longer counts FREE ZONE notes and judged zones, so the main BPM of a chart that puts many of them in a faster or slower part is that of its notes again. beatoraja, whose `MAINBPM` it is, drops both. The new `countBeatorajaNote` tells how many notes beatoraja counts a resolved note as.
