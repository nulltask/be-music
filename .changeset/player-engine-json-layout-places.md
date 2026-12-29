---
'@be-music/player-engine': minor
---

Fix LR2 EXTRA MODE and SP TO DP for a BMS chart that has a `#WAVxx` line without a file name: starting the play failed.

The LR2 placement of a NONSTOP course reads LR2's first note from the chart's own events, no longer from its source text. Only the object lines outside control flow such as `#RANDOM` count.

Take charts in the new places of Be-Music JSON.
