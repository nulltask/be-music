---
'@be-music/player-engine': patch
---

Verify a NONSTOP run whose stages have very fast sections. The rounding of the play document takes the end off a long note of a microsecond, and leaves out one of two mines that stand close behind a long note, and `verifyReplayChart` then refused the genuine play. It now takes both from the stitched chart.
