---
'@be-music/chart-writer': minor
---

Report everything a converted chart loses, not only the losses that change judging. The writers read their output back and compare it with the chart, so a field they do not write is named in a report instead of vanishing.

- `onDiagnostic` has new codes: `control-flow`, `play-mode`, `free-zone`, `potion`, `option`, `sound-file`, `sound-playback`, `text`, `bar-lines`, `object`, `metadata` and `unknown-field`.
- `bms-stringify` prints the reports to standard error.
- The absolute TOTAL of a chart stitched from a bmson NONSTOP course is written to BMS as `#TOTAL`, and no longer to bmson as a percentage.
- An object on a channel no format defines (`AA`) becomes a background note in bmson. It was given a lane, which made it a judged note and changed the play mode.
