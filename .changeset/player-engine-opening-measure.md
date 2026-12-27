---
'@be-music/player-engine': minor
---

Let a play start before its chart, so that a note at the chart's very start can be seen coming and pressed early. Such a note was on the judgment line the moment the play started.

`openingMeasureSeconds` starts the play that long before the chart's second 0, and `resolveOpeningMeasureSeconds` gives the length LR2's blank measure has: one measure when a note or an invisible note stands at the start of measure 0. The chart keeps its times, so the play clock is negative until the chart starts. `AudioSession.start` is given the second the play starts at, and `@be-music/player-engine/lanes` exports the choices as `OPENING_MEASURES`.

A replay records the length as `play.openingMeasureUs` and plays back from there. A replay without the field starts with its chart, as before.
