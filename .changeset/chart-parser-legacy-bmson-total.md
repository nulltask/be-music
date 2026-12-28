---
'@be-music/chart-parser': patch
---

A v0.21 bmson chart recovered the gauge far too fast and was judged at the default width: its `total` was read as a percentage and its `judgeRank` was dropped. The `total` is now an absolute TOTAL, as `#TOTAL` is, and `judgeRank` is read as `judge_rank`. The fingerprint of such a chart changes when it has either field.
