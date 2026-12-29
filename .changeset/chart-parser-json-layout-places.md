---
'@be-music/chart-parser': minor
---

Read charts into the new places of Be-Music JSON: `metadata.lnMode`, `resources.scroll` / `speed` / `exRank`, `idBase`, `bmson.barLines` and `bms.wavLines`. A Be-Music JSON file with the earlier ones has to be made again from its chart.

- Keep the order of the `#WAVxx` lines, and of the lines that decide LR2's first note, with `preserveObjectLines: false` too.
- Refuse a bmson chart with more than 100,000 bar lines.
- Read the `editor` section of a Be-Music JSON file as it is. A file where it is not an object of objects is refused.
