---
'@be-music/app-play': patch
---

Fix the level and the table name on the decide screen of beatoraja skins that read them as they load, such as mz-select, which showed `HYPER0` for a level 5 chart. The chart's `#RANDOM` branches are now drawn before the skin loads, so the skin, the screen and the play have the same ones.
