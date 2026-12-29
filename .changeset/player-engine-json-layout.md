---
'@be-music/player-engine': minor
---

Fix the judge windows of bmson charts under the `plugout` ruleset. It took a `judge_rank` for a `#RANK` of the same number, so a chart with `judge_rank: 100` (NORMAL) was judged as EASY; it now takes the nearest plugout rank of the percentage, as for `#DEFEXRANK`. Replays recorded before keep their own result.

The replay of a NONSTOP course that is stitched as a bmson chart from BMS stages without `#TOTAL` records a TOTAL of 100%, the default of bmson charts. The gauges are the same.

Take charts in the new layout of Be-Music JSON, with a unit on `metadata.rank` and `metadata.total`.
