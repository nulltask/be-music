---
'@be-music/chart-model': patch
---

Read a character that is no hexadecimal digit in a channel `03` object as `0`, as LR2 does: `1G` is BPM 16, not BPM 1.
