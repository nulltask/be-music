---
'@be-music/chart-parser': minor
---

Read KaleidBeat's `.bmc` commands and its `.bmd` dialect (`parseBMS(text, { bmd: true })`, `parseChart(text, 'bmd')`): the headers are kept in fields of `bms`, and `#CONDITIONAL` blocks are kept in `bms.controlFlow` with their first `#DEFAULT` block played and an `unsupported-conditional` diagnostic.

Read UE-style `#8K` and give `#4K` priority over `#6K` as Qwilight does.

Read `#DISPLAYBPM` and numeric bmson `info.display_bpm` as selection metadata.

Keep the `#4K`, `#6K` or `#8K` keyboard of a chart read from Be-Music JSON.
