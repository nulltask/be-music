---
'@be-music/player-scene-model': minor
---

Keep the time a judgment takes the same however long the play is: the gauge, score, timing and judgment histories of a play state were copied whole at every judgment, and now grow in storage the states share. `PlayState` types them as `PlayHistory` (`length`, `at`, `slice`, iteration); `playHistoryArray` gives one as an array, and `skinPlayState` gives a state with arrays for skins.
