---
'@be-music/skin-lr2': minor
---

Fix the judge rank an LR2 skin shows for a bmson chart: a `judge_rank` of 100 (NORMAL) showed as EASY. `resolveLR2JudgeRankOp` takes the `metadata.rank` of a chart, with its unit, instead of a number.
