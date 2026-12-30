---
'@be-music/app-scoreboard': patch
---

The ranking API no longer tells who played a chart that is not listed yet. `GET /api/v0/charts/{chartFingerprint}/scoreboard` named its players to anyone, signed in or not, and `/scoreboard/me`, the answer to a submission and the chart's page counted them, while the page itself promised to show each player their own record alone. Each of them now tells a player of their own plays only until the chart is listed; the ranking of rivals tells of theirs once the player has a record on the chart, as the list of opponents does.
