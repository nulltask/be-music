---
'@be-music/chart-parser': patch
---

Read an empty or non-numeric `#BPMxx` as 0, as LR2 does, so its channel `08` objects keep the tempo. The line was ignored, which left the slot undefined: the chart ran at 1 BPM with the scroll reversed.
