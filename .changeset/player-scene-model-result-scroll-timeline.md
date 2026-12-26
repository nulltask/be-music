---
'@be-music/player-scene-model': minor
---

Add `PlayResult.scrollModifierTimeline` (and a `scrollModifierTimeline` fact of `playResultFromPlayState`), the SCROLL values a play with scroll ADD or SOFTLANDING drew, so a result screen can plot the chart as the play ran it. `joinCourseStageHistories` and `playResultFromCourseRun` keep the scroll modifier and its values of the stage last played.
