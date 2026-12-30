---
'@be-music/player-engine': patch
---

Verify a NONSTOP run through a chart with KaleidBeat potions. `verifyReplayChart` took the mines of such a run from the stitched chart but not its potions, so it refused every genuine play with one as a mismatch, and with it the Scoreboard refused the run. A play with its potions taken out passed instead, and is now refused.
