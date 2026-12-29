---
'@be-music/chart-parser': minor
---

Read charts into the new layout of Be-Music JSON, where a value has one place and `metadata.rank` / `metadata.total` have a unit. The parsed charts are about a third smaller as JSON.

- Add `listObjectLinesOutsideControlFlow`, the object lines that `preservation.bms.objectLines` used to copy.
- A bmson chart without `total` or `judge_rank` has no `metadata.total` or `metadata.rank`, where it had the default `100`.
- A Be-Music JSON file in the earlier layout has to be made again from its chart. The reader refuses a `rank` or `total` without a unit, and reads only the documented key of a field, not the keys of a bmson document (`chart_name`, `bpm_events`) or lowercase variants.
