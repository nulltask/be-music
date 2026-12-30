---
'@be-music/player-skin-sdk': minor
---

Show the clear lamp the play was given. An assisted full combo read FULL COMBO on the built-in result while its record kept EASY, a 9 KEY course whose combo an empty POOR broke read PERFECT, and the result of an assisted replay played back left out ASSIST. `resolveResultLamp` and `resolveResultPlayTag` now read `lamp` and the new `assisted` of `BeMusicResultData`, which also gains `missCount`, `finalGauge`, `savesScore` and `battleMode`; a call without them works as before.
