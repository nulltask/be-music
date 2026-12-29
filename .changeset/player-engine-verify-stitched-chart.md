---
'@be-music/player-engine': minor
---

`verifyReplayChart` compares a NONSTOP play too when it is given the rebuilt stitched chart as its third argument, `StitchedChart`. It also refused two plays that were genuine, and accepted an edit it should not have:

- A play of a chart with two `#EXRANK` values so close that the play document holds them as one, such as 80 and 80.00001, now verifies.
- So does a play of a chart with a `5x` / `6x` long note on a FREE ZONE column.
- A replay that records a note of a FREE ZONE column as a scored one is now a mismatch.
