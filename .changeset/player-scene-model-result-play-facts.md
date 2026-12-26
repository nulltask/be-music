---
'@be-music/player-scene-model': minor
---

`PlayResult` can carry the options a play ended with (`playOptions`), the target it paced against (`target`) and whether the play skin flips the result (`flipResult`), and `CourseStageHistory` keeps each stage's options, so a result skin can show them.

`PlayState` and `PlayResult` list the judgment of every note, the autoplayed ones included (`judgments`), and `PlayResult` carries the key lanes' judge windows (`judgeWindows`), for a graph of a play's judgments over the chart and of its timings.
