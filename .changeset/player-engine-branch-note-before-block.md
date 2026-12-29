---
'@be-music/player-engine': patch
---

Leave an empty POOR out when judging a replay again near a note that a `#WHEN` branch puts in front of its own `#CONDITIONAL` block. Such a note is never in play, but once another block's tempo had moved it, re-judging took it to be on the lane until then.
