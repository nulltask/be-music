---
'@be-music/player-scene-model': minor
---

Add `resolveListedChart`, which gives a library chart as a song list shows it before any `#RANDOM` draw, resolved once per chart. The play variant and key mode of a library chart now count the lanes used only in the `#DEFAULT` branches of KaleidBeat `#CONDITIONAL` blocks, so a 7 KEY chart of that kind is no longer listed as 5 KEY.
