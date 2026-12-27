---
'@be-music/player-engine': minor
---

Play a chart whose first note stands at its very start one measure later, as LR2 does. Such a note was on the judgment line the moment the play started, with no early side to press it on.

`applyOpeningMeasure` puts the blank measure in front of a resolved chart when it needs one: a note or an invisible note at the start of measure 0. `'OFF'` leaves the chart as written. `resolveOpeningMeasureSeconds`, `resolveChartBPMs` and `movePracticeRange` read such a chart, and `@be-music/player-engine/lanes` exports the choices as `OPENING_MEASURES`.

A replay records the length of the blank measure as `chart.openingMeasureUs`, so playback, re-judging and chart verification keep the times of the play. A replay without the field plays as written, as before.

`prepareNonstopCourse` moves the first stage the same way and takes `openingMeasure` to leave it as written.
