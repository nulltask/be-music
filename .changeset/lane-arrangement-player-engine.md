---
'@be-music/player-engine': minor
---

Add the live play's lane arrangement to `@be-music/player-engine/lanes`: `arrangeChartLanes` applies DP FLIP, the BATTLE arrangements, each side's lane option, a chart's ALL / ALL+ shuffle and M-RAN to a prepared chart and returns the seeds it drew from, and `applyRandomMode`, `applyBattleRandomMode`, `pairTwoPlayerTwins`, `flipDPChannel` and `collectLR2SortObjects` expose its steps. They draw only from the seeds and the random the caller passes, so any host arranges a chart as the web player does.
