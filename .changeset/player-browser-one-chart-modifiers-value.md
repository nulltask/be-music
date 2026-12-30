---
'@be-music/player-browser': patch
---

Hand the options that change the chart to the engine once, on the prepared chart. The player resolved them twice, for the chart and for the engine, so a change to one could leave the play judged or recorded with options other than those of the chart on screen.
