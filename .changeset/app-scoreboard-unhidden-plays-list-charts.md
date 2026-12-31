---
'@be-music/app-scoreboard': patch
---

A chart is now listed when a hidden play is shown again and makes its player the second one on the chart. It stayed unlisted, with its ranking kept from everyone but its own players, until somebody played it once more. The same happened when the database failed right after a play was stored. The chart is now listed in the same transaction as the personal bests, whichever change gave a player theirs.
