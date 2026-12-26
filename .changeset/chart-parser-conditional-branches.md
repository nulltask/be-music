---
'@be-music/chart-parser': minor
---

Add the `conditionalBranches` option to `resolveBMSControlFlowWithDraws`: it keeps the objects of every KaleidBeat `#CONDITIONAL` branch, each tagged with its block and branch, and lists the blocks in `bms.conditionalBlocks`. Be-Music JSON input keeps both.

Preserve nested BMS conditional branches and their parent tags in Be-Music JSON.

Keep BMS channel 02 declarations with their branch when collecting all choices.

Retain conditional reversal paths when resolving the default chart and reading chart JSON.
