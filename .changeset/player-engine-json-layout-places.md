---
'@be-music/player-engine': minor
---

Fix LR2 EXTRA MODE and SP TO DP for a BMS chart that has a `#WAVxx` line without a file name: starting the play failed.

The LR2 placement of a NONSTOP course reads LR2's first note from the chart's own events, no longer from its source text. Charts with object lines inside `#RANDOM` have one now too.

Take charts in the new places of Be-Music JSON.
