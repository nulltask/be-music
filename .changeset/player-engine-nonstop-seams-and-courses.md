---
'@be-music/player-engine': minor
---

NONSTOP courses are stitched by new rules, version 9. Replays made under versions 1 to 4 are still rebuilt by their own rules. A server that rebuilds NONSTOP runs needs this version before its players do, or it refuses their runs as made by an unknown version.

How the stages are joined:

- A note or sound that falls inside another stage's STOP keeps its own time. It sounded, and was judged, when the STOP began.
- A note that starts while a long note of another stage is held on its lane is left out, as LR2's lanes do. Two such long notes could take each other's ends.
- A note of the next stage where a long note of the stage before ends stays a note. In BMS output it became background sound. A long note that does become background sound no longer leaves its release sound behind in bmson output.
- The title image of the first stage is kept, as are its loading and ready images.
- Two notes that two stages have at one time are given to their own stages. They could go to each other's, and the stage results with them.
- The stitched chart keeps the mines on a note or inside a long note, so that a replay recorded with them plays with them. A new play leaves them out.
- KaleidBeat's extensions work across stages: the potions and dummy notes of a stage, its judged FREE ZONEs, and declared 4K, 6K and 8K keyboards. Where two stages meet, a later stage's zone that starts before the earlier one ends is left out, and overlapping zones on one side of a stage are reported (`overlapping-free-zones`) when their boundaries cannot be kept.
- A `.bmd` stage plays its synthesizer sounds with its own SoundFont, which `assetPath` is asked for with the new kind `soundfont`, and its mines keep their damage.

A stage cut out of a NONSTOP play is judged on the gauge of the whole play, whose note counts it carries (`play.course.gaugeNotes`, `ReplayGaugeNotes`). The values of its gauge came from the stage's own notes, so LR2's HARD took more for a miss than it had in the play. Stages of earlier course replays are corrected as well.

Courses and their files:

- A RANDOM MIX, or any other draft longer than LR2's course maker takes, has its connection after every stage (`createRandomMixCourse`, `finishCourseDraft`), and `withNonstopConnection` changes any connection of a course of more than ten stages and keeps the others. The hash held FADE after the sixth stage and later, and an edit made the course play with it.
- Stitching a course of about 115,000 objects or more no longer throws a `RangeError`.
- A table page with a character reference out of range, such as `&#x110000;`, loads. The reference stays as written.
- A `.lr2crs` file with an unclosed `<course>` keeps the courses after it.
- A replay with a `__proto__` key in its results is refused with a `ReplayParseError`. A course replay with one failed with a `TypeError`, and a single replay ignored it.
