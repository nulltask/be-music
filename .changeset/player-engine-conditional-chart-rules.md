---
'@be-music/player-engine': patch
---

Fix how a KaleidBeat `#CONDITIONAL` block works on the chart around it. A play is now judged and sounds as the same chart written without the blocks, with the lines of the branches taken:

- A long note begun outside a block always ended where the `#DEFAULT` branch has its end, for `5x` / `6x` and `#LNOBJ` alike. It now ends where the branch taken has it, or at the block when that branch has none.
- A note outside a block and a note of a branch at the same lane position were both judged, so one press gave a PGREAT and the other note a POOR; with a note of the `#DEFAULT` branch there, both were gone once another branch was taken. One note is now judged there.
- A block written behind a later one in the file was evaluated late, and the notes of its branch came as extra POORs. Blocks are now evaluated in the order of their positions.
- A block without a `#DEFAULT` took its first branch when no condition held. It now takes none, as an `#IF` that does not hold.
- A BPM, STOP, SCROLL or SPEED object or a measure length of a branch counted even where a line below the block had one for the same place. The later line of the file now counts.

The replay records the notes that were in play and the ends they were played to, so re-judging gives the result of the play. Charts without `#CONDITIONAL` are unchanged.
