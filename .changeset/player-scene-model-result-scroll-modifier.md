---
'@be-music/player-scene-model': minor
---

Add `PlayResult.scrollModifier`, the scroll modifier a play or a replay played back ran with, and `PlayResult.scrollModifierTimeline`, the SCROLL values a play with scroll ADD or SOFTLANDING drew, so a result screen can plot the BPM and the chart as the play ran them. `playResultFromPlayState` takes both as facts. `joinCourseStageHistories` and `playResultFromCourseRun` keep those of the stage last played, and a NONSTOP run those of its stitched play.
