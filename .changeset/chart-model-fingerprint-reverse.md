---
'@be-music/chart-model': patch
---

The fingerprint of a BMS chart with a negative `#BPM` header, which plays as reverse scroll, keeps that BPM instead of writing 130. The Scoreboard refused genuine plays of such a chart as another chart's. These charts get new fingerprints.
