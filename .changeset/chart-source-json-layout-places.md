---
'@be-music/chart-source': minor
---

Give every fact of a chart its own section in `BeMusicJSON`, and editing tools a section for their data ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). `preservation` is now only for writing a chart back to its format: without it, a chart plays, judges and hashes the same.

- `metadata.lnMode` is the long-note mode of any chart. It replaces `bms.lnMode` and `bmson.info.lnType`.
- `resources.scroll`, `resources.speed` and `resources.exRank` replace the tables of those names in `bms`.
- `idBase` on the chart replaces `bms.base`, and `resolveIdBase` replaces `resolveBMSBase`.
- `bmson.barLines`, the number of bar lines, replaces `bmson.barlinesSuppressed` and `preservation.bmson.lines`. `0` is an explicit `lines: []`.
- `bms.wavLines` and `wavLinesAbove` have the order of the `#WAVxx` lines, which LR2 groups sounds by.
- `lr2LineOrder` on an event has the order of its line where that tells LR2's first note, which the LR2 placement of a NONSTOP course uses.
- `editor` has what editing tools keep with a chart, by the name of the tool. Add `cloneEditorFields`, which copies it.
