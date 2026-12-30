---
'@be-music/player-engine': patch
---

Re-judge a press that LR2 passes on after a BAD as it was played where a `#CONDITIONAL` block had yet to decide the next note. When the lane had a note at that place and the block could bring another version of it back, the play could wait for the block while re-judging judged the note at once, and a later press then reached another empty POOR count. Both now wait for the block.
