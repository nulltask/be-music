---
'@be-music/app-scoreboard': patch
---

A chart BMS Search cannot answer about no longer holds up the hourly check of the others: the charts due are asked in turn, by when each was last asked, where 20 charts that kept failing used to be asked every hour and no other ever was. Migration `0034` adds `chart.chartset_asked_at` for it.
