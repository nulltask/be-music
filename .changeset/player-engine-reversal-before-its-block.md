---
'@be-music/player-engine': patch
---

Re-judging an LR2 play gave another empty POOR or mine count than the play when a `#CONDITIONAL` branch brought a negative BPM, took one away or moved it, and a key was pressed near a mine just before the block. An LN let go early there under beatoraja could also get another judgment. The replay kept only the reversal after the last block, and re-judging used it for every input. A block that changes the reversal now records the one before it (`previousReversal`), and an input before the block is judged by that one.
