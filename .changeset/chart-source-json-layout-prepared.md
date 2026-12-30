---
'@be-music/chart-source': minor
---

Keep what preparing a chart for play works out apart from what its file says ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). It is in `prepared`, on the chart (`PreparedChart`) and on an event (`PreparedEvent`), and only in memory.

- `prepared.wavGain`, `prepared.wavSourceFormat`, `prepared.wavSynthesis` and `prepared.bmpSourceFormat` replace the tables of those names in `resources`.
- `prepared.channel26Role`, `prepared.conditionalBlocks` and `prepared.conditionalReversals` replace the fields of those names in `bms`.
- `event.prepared.conditional` replaces `event.conditional`, and `event.prepared.sampleOffsetSeconds` / `sampleDurationSeconds` replace those in `event.bmson`.
- Add `isPreparedChart`, which tells such a chart from one that a file can hold.
