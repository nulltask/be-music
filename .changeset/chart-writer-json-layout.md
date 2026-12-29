---
'@be-music/chart-writer': minor
---

Write charts from the new layout of Be-Music JSON, where `metadata` alone has the rank, TOTAL, title and files of a chart.

- Fix edits lost in bmson export: a changed `metadata.title` or `metadata.total` of a bmson chart was written only if `bmson.info` was changed too.
- An edited bmson chart without `total` is written without one, instead of with `total: 100`.
- A bmson `judge_rank` is written to BMS as `#DEFEXRANK`. A BMS chart with both a `#DEFEXRANK` and a rank in percent is written with the `#DEFEXRANK`, the one it is played with.
