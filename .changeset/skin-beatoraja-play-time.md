---
'@be-music/skin-beatoraja': patch
---

Fix the play time, the time left and the song progress at a tempo other than 1: they followed chart time, and now follow the time played as beatoraja does. `BeatorajaPlayClock.time` carries it. The song length stays the chart's own.
