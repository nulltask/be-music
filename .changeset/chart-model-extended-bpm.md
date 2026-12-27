---
'@be-music/chart-model': minor
---

Adds `resolveExtendedBPM`, the BPM a channel `08` object sets, and `isReversingBPMEvent`, whether that object reverses the scroll. Both read a `#BPMxx` that a BMS chart does not define as -1, as LR2 does, so every reader of these objects now agrees with the timing.
