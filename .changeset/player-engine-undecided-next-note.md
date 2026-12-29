---
'@be-music/player-engine': patch
---

Keep the empty POOR of a press just before a `#CONDITIONAL` block when an earlier press had already judged the first note ahead. LR2 charges it on the next note, which the block could take away, so judging the replay again could not find that note and left the empty POOR out. A replay now records its time in `undecided.unjudgedTimesUs`; older replays are judged as before.
