---
'@be-music/skin-beatoraja': minor
---

beatoraja skins read these values as beatoraja 0.9.0 gives them:

- The level bars of the select screen fill at level 9 on 5 and 10 keys, 12 on 7 and 14, and 50 on 9; every key mode filled at 10.
- A course bar shows its title on the title texts; they were empty.
- The CONSTANT op (400) is lit on the decide and result screens too.
- A course result shows the average duration over its stages; it showed 0.
- The timer for a score past the target's (352) stays off in a play without a target; it started at once.

New `beatorajaResultDurationMs` is the average duration a result shows.
