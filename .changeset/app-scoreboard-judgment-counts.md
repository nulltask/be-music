---
'@be-music/app-scoreboard': minor
---

Rate a play over its own judgments on charts with charge notes. A charge note is judged twice but counted once in the chart's note count, so the chart page and a player's average and DJ LEVEL spread read too high, up to 75% where the play's own page said 60%. Each entry of `GET /charts/{chartFingerprint}/scoreboard` carries the `noteCount` of its play.
