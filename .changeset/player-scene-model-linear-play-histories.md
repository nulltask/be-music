---
'@be-music/player-scene-model': minor
---

Keep the time a judgment takes the same however long the play is: the gauge, score and timing histories of a play state were copied whole at every judgment, and grow in storage the states share instead. Seeking a play rebuilds its judgments, timings and early / late counts faster too.

`PlayState` types its histories as `PlayHistory` (`length`, `at`, `slice`, iteration) instead of arrays. `playHistoryArray` gives one as an array, and `skinPlayState` gives a state with arrays for skins (`SkinPlayState`).
