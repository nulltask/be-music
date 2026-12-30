---
'@be-music/player-engine': patch
---

Verify a genuine play of a chart whose very fast tempo puts several `#EXRANK` changes in one microsecond. `verifyReplayChart` matched the changes one by one and reported a `judge-rank` mismatch; it now compares the rank in force after each instant.
