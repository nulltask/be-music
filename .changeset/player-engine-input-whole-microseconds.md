---
'@be-music/player-engine': patch
---

Judge every key event on the whole microsecond its replay records. A press was judged at the finer time of its key event, so one within half a microsecond of the edge of a judgment window could be a GOOD in the play and a BAD in its replay.
