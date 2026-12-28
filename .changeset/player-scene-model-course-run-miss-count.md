---
'@be-music/player-scene-model': minor
---

Give a course run's result what a result skin shows of a play:

- `PlayResult.courseRun.missCount` is the BP the run was summed with. It counts the notes of the stages the run never reached, and the summed judgments alone cannot tell a mine hit or the branches of a `#CONDITIONAL` chart apart.
- `PlayResult.earlyLate` adds up the early and late judgments of the stages (`CourseStageHistory.earlyLate`). A course result had none, so a beatoraja skin showed 0 for each of them.
- `PlayResult.judgeTimings` holds the timed judgments of the stages, and `courseRun.playedNotes` the notes of the stages they are of, so a skin can show the timing of the whole course.
- With the new `lastStageSong` option of `playResultFromCourseRun`, the result shows the song of the stage last played under the course's name, its own subtitle included, as beatoraja's course result does. Without it the song stays the first stage's, with the stages reached as the subtitle.
