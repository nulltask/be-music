---
'@be-music/chart-model': minor
---

Add `resolveExtendedBPM`, the BPM a channel `08` object sets, and `isReversingBPMEvent`, whether that object reverses the scroll. Both read a `#BPMxx` that a BMS chart does not define as -1, as LR2 and the chart's timing do.
