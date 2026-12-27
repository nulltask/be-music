---
'@be-music/player-engine': minor
---

NONSTOP courses are stitched by rule version 6, and a stage cut out of a NONSTOP play carries the note counts of the whole play (`play.course.gaugeNotes`, `ReplayGaugeNotes`). Replays made under versions 1 to 5 are still rebuilt by their own rules. A server that rebuilds NONSTOP runs needs this version before its players do, or it refuses their runs as made by an unknown version.

- A note or sound that falls inside another stage's STOP keeps its own time. It sounded, and was judged, when the STOP began.
- A note that starts while a long note of another stage is held on its lane is left out, as LR2's lanes do. Two such long notes could take each other's ends.
- Potions and dummy notes of a BMD stage stay in the stitched chart. They were lost.
- Two notes that two stages have at one time are given to their own stages. They could go to each other's, and the stage results with them.
- A stage cut out of a NONSTOP play is judged on the gauge of the whole play. The values of its gauge came from the stage's own notes, so LR2's HARD took more for a miss than it had in the play. Stages of earlier course replays are corrected as well.
- `withNonstopConnection` changes any connection of a course of more than ten stages and keeps the others, and RANDOM MIX writes the connection it was drawn with into the hash for every stage. The hash held FADE after the sixth stage and later, and an edit made the course play with it.
- Stitching a course of about 115,000 objects or more no longer throws a `RangeError`.
- A table page with a character reference out of range, such as `&#x110000;`, loads. The reference stays as written.
- A `.lr2crs` file with an unclosed `<course>` keeps the courses after it.
- A replay with a `__proto__` key in its results is refused with a `ReplayParseError`. A course replay with one failed with a `TypeError`, and a single replay ignored it.
