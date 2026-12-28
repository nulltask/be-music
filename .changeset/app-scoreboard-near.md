---
'@be-music/app-scoreboard': minor
---

`GET /api/v0/me/near` lists the charts on which the player is just short of a clear (a failed play that ended within 10 points of its gauge's clear border) or of the place above theirs (within 1% of the maximum EX score, counted over the chart's judgments). Each chart is listed once, the nearest goal first, with its `judgmentCount`.
