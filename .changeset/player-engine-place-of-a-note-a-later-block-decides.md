---
'@be-music/player-engine': patch
---

Re-judging an LR2, DX Mode or plugout play could give another number of BADs or empty POORs than the play when a key was pressed between a `#CONDITIONAL` block that moves an object and the one that decides whether the object is in play. The replay did not tell where the object was in between, so re-judging missed a mine that had made the press wait, or passed a BAD on to a note that was out of reach. `movedFrom` now has these places too.
