---
'@be-music/player-skin-sdk': patch
---

`resolveChartStats` and `resolveChartRowFacts` now read the `#DEFAULT` branches of KaleidBeat `#CONDITIONAL` blocks. The length, BPM range and LN / STOP / MINE tags of such a chart left the blocks out.
