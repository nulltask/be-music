---
'@be-music/player-scene-model': minor
---

`PlayResult` can carry the options a play ended with (`playOptions`), the target it paced against (`target`) and whether the play skin flips the result (`flipResult`), and `CourseStageHistory` keeps each stage's options, so a result skin can show them.

`PlayState` and `PlayResult` list the judgment of every note, the autoplayed ones included (`judgments`), and `PlayResult` carries the key lanes' judge windows (`judgeWindows`), for a graph of a play's judgments over the chart and of its timings.

`ChartRanking` describes a chart's internet ranking and the rival to compare with (`OFFLINE_RANKING` without one), `LibraryChart.addedAtMs` says when a chart entered the library, and `resolveCourseRunScore` adds up a course run's displayed score.

`REPLAY_AUTO_SAVE_RULES` lists the save rules a replay slot can follow, beatoraja's and LR2's (`lr2:clear`, `lr2:full-combo`), and `scoreTargetLabel` names a score target with its rate.
