---
'@be-music/player-scene-model': minor
---

Keep everything a NONSTOP run's stitched play says of itself on the run's result. The new `playResultFromNonstopRun` starts from the play's `PlayResult` and replaces only what the course decides: the lamp and the verdict, the BP, the course's name, the stages reached and the trophy. `playResultFromCourseRun` built the result from the course log again and left out the result flip, the judgment of each note, the judge windows and the length of the play; it now reads a NONSTOP run from its log alone.
