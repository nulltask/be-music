---
'@be-music/chart-source': minor
---

Keep each value of a chart in one place in `BeMusicJSON` ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). A chart had its title, TOTAL and other values in both `metadata` and `bmson.info`, and its object lines in both `preservation.bms.sourceLines` and `objectLines`, so an edit of one copy left the other behind.

- `metadata.rank` and `metadata.total` are objects with the unit of the value: `BeMusicRank` (`index` for `#RANK`, `percent` for a bmson `judge_rank`) and `BeMusicTotal` (`absolute` or `percent`).
- `metadata.preview` is the preview file of any chart; `bms.preview` and `bmson.info.previewMusic` are gone.
- `bmson.info` has only what no other format has. Read the title, artist, genre, level, initial BPM, judge rank, TOTAL and image files from `metadata`.
- `preservation.bms.objectLines`, `bms.option`, `bms.wavCmd`, `bmson.info.totalUnit`, `lrx.level` and the type `BMSObjectLineEntry` are gone. Use `listObjectLinesOutsideControlFlow` of `@be-music/chart-parser`, `bms.options` and `bms.wavCmds`.
