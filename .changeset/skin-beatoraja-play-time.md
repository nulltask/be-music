---
'@be-music/skin-beatoraja': patch
---

Fix the play time, the time left and the song progress at a tempo other than 1: they followed the chart's time instead of the time played, which beatoraja shows. `BeatorajaPlayClock.time` carries it. The song length stays the chart's own.
