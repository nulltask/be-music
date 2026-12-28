---
'@be-music/app-scoreboard': patch
---

Answer the same play or course run sent twice at once with the stored result. The request that finished last returned 500 and left an unused replay in storage.

- Answer a course run sent again with `notSimulated` as the first time. The answer left out which rulesets cannot judge the run, so Be-Music Play dropped its note about them.
- Rank a player among the others only when they send an older, lower play again. It came back one place below their own better play.
- Ask again before a cached course replay is used, as for a play's replay. It was kept for a year, so a run its player hid later could still be read.
