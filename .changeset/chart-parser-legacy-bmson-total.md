---
'@be-music/chart-parser': patch
---

Fixes v0.21 bmson charts:

- They recovered the gauge far too fast and were judged at the default width: their `total` was read as a percentage and their `judgeRank` was dropped. The `total` is now an absolute TOTAL, as `#TOTAL` is, and `judgeRank` is read as `judge_rank`. The fingerprint of such a chart changes when it has either field.
- A chart with a `null` in `bpmNotes` or `stopNotes` failed to load. The entry is now skipped, as in a 1.0.0 chart.
