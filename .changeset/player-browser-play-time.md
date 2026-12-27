---
'@be-music/player-browser': minor
---

Fix the time played at a tempo other than 1, or in a chart that sets its own speed with `#OPTION`: the result, the player's totals and the play screens of LR2 and beatoraja skins counted chart time instead, and beatoraja's play timer ran at the chart's pace. The wait after the last note also takes the chart's own speed into account. `PlayScene.getChartSeconds()` returns the chart second a play is at.
