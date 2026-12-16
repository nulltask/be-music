---
'@be-music/player-engine': minor
---

A replay of a `#CONDITIONAL` chart records the `LAMP` its play started with (`chart.conditionalLamp`). `preparePlaybackChart` takes `conditionalChart`, so a host that prepares the chart itself plays every branch, and a frame note carries `conditionalHidden` for a note of a branch the play is not taking.
