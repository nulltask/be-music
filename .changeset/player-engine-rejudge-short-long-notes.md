---
'@be-music/player-engine': patch
---

Judging a replay again under the ruleset it was played with gives the score of the live play in three more cases:

- Under plugout rules, when a scratch was pressed after the tail of a very short CN or HCN. The live play judged the tail BAD, because it did not yet count the key as held; it now gives the tail PGREAT, as playing the replay back and judging it again do.
- When a CN or HCN ends in the microsecond it starts in, which a very fast tempo makes. Judging the replay again gave it one judgment instead of two.
- On a chart with an LR2 negative-BPM reversal, when a mine was still behind a note at the reversal and the note was judged after it. Either the play or the re-judged replay could set the mine off. It now stays frozen like the mines past the reversal.

A replay recorded before keeps the result of its play; judging it again can now give another score in the second and the third case.
