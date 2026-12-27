---
'@be-music/chart-parser': patch
---

A v0.21 bmson chart with a `null` in `bpmNotes` or `stopNotes` failed to load. The entry is now skipped, as in a 1.0.0 chart.
