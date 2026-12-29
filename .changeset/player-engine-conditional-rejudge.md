---
'@be-music/player-engine': patch
---

Judging a replay of a chart with `#CONDITIONAL` blocks again under the ruleset it was played with gives the score of the live play in more cases. The replay format stays the same:

- When a block changes a note that its own branches do not hold: one of another block at the same place on the lane, or a long note whose objects the block pairs up differently. A press shortly before such a block was judged at once, as if the note were missing. It now waits for the block and is judged at the time of the press, as on the chart written without blocks.
- With ANY KEY, when a press shortly before a block waited for a note or mine of the lane it was heading for. Every press that waits now gets its lane once the block has picked its branch.
- When a press just before a block found no note, under the rulesets that look at the next note only, such as LR2. Re-judging counted the notes that came in at the block, and charged an empty POOR that the play had not.
- When LR2's ADD MINES put a mine at the place of one that a block leaves out. The block took the added mine away too.
- When LR2's EXTRA MODE made a long-note object a tap. A later block took the note away after a press had judged it, because it looked like the object of another branch.
- When a press that waited for a block was near a mine that had already gone off. The play set the mine off again.
- When a block came after a long note had been held to its tail, or put a tail at the head of a note. The replay gave the long note an end that the play had not judged it at.
- When a long note ended, or was let go, between two presses that waited for the same block. It was still held at the second press, so an ANY KEY press went to another lane.

A long note first pressed after its tail also settles with that press now when a replay is played back, on every chart. It settled at the next judgment, which could change the max combo.

A replay recorded before keeps its re-judged result, except for an empty POOR that the play had not. When you watch one of a chart with `#CONDITIONAL` blocks, the presses shortly before a block wait for it as they do in a new play, so the score can differ from the recorded one.
