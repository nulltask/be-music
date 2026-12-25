---
'@be-music/player-scene-model': minor
---

Add `PlayResult.scrollModifier` (and a `scrollModifier` fact of `playResultFromPlayState`), the scroll modifier a play or a replay played back ran with, so a result screen can plot the BPM the play had. `playResultFromCourseRun` keeps it from the history it is given, as a NONSTOP run passes its stitched play's result.
