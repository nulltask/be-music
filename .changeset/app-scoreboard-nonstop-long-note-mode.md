---
'@be-music/app-scoreboard': patch
---

Refuse a NONSTOP course run that plays the LNs of its charts, or of a course that asks for LN, as charge notes (`replay-chart-mismatch`). Each counts twice, so such a run could score more than the course allows. Runs that a player without the matching fix recorded this way are refused too; results already stored stay.

The notes of a course with a negative BPM or STOP are checked too, and a run is no longer refused for a mine right behind the end of a long note of the stage before.
