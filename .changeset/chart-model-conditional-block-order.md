---
'@be-music/chart-model': patch
---

List the KaleidBeat `#CONDITIONAL` blocks of a resolved chart (`bms.conditionalBlocks`) in order of position, also when none is nested; those at one position keep the order of the file. A block written behind a later one was evaluated late. The play fingerprint of such a chart changes when a branch of it reaches negative BPM, because `conditionalReversals` lists the blocks in the same order.
