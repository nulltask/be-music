---
'@be-music/chart-parser': minor
---

Add `resolveUndrawnControlFlow`, which builds the chart a song list shows before any draw: the unconditional content plus the `#DEFAULT` branches of the KaleidBeat `#CONDITIONAL` blocks outside every `#IF` / `#SWITCH`. A chart without `#CONDITIONAL` is returned as it is.
