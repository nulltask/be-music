---
'@be-music/chart-model': minor
---

Give a bmson chart another fingerprint than a BMS chart that is judged with other windows. `judge_rank: 60` and `#DEFEXRANK 60` were written alike, though the `lr2` and `beatoraja` rulesets give them different windows. A fingerprint document now holds a bmson judge rank as `{ "bmson": v }`. The chart and play fingerprints of every bmson chart change; those of other charts do not.
