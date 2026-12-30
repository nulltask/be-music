---
'@be-music/player-engine': patch
---

Re-judging an LR2 play gave more empty POORs than the play when two `#CONDITIONAL` blocks in turn moved a mine and a key was pressed near it between them. The replay kept only the first and the last place of the mine, so re-judging found no mine ahead to take the press. `movedFrom` now has the places of mines as well as notes, and re-judging puts both back where they stood between two blocks.
