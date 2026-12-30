---
'@be-music/player-engine': patch
---

Re-judging an LR2 play could give other judgments than the play when a key was pressed shortly before a `#CONDITIONAL` block that decides a note another block had moved. The replay did not tell when a moved long note was out of play or which block decided it, so the press took it too early, and re-judging had a charge note leave its lane before the block took it away, which passed a BAD on to the next note. The replay now has `absence` and `decidingBlock` on a moved note too.
