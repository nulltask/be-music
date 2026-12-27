---
'@be-music/app-scoreboard': minor
---

Rate a play over its own judgments on charts with charge notes. A charge note is judged twice but counted once in the chart's note count, so the chart page and a player's average and DJ LEVEL spread read too high, up to 75% where the play's own page said 60%.

- Work out an event's maximum, and the 1% of the Close list and of the place above in the web player's Almost there folder, from the judgments of the chart. An event could total more than its maximum.
- Give each entry of `GET /charts/{chartFingerprint}/scoreboard` the `noteCount` of its play, and each chart of an event or a list its `judgmentCount`.
