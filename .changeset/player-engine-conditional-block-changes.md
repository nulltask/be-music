---
'@be-music/player-engine': patch
---

Re-judge a play of a chart with `#CONDITIONAL` blocks as it was played. A key pressed shortly before a block, or between two of them, could get another judgment, empty POOR or mine than in the play, as the replay held the notes only as the play left them. It now records what each block did to them (`changes` and `deciding` on a note, `parent` and `earlierTimes` on a block), and re-judging runs the blocks one by one. A replay recorded before is judged with the notes as the play left them. `movedAtUs` and `undecided` are still read, but no longer written or used.
