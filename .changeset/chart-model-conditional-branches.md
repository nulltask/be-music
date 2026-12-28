---
'@be-music/chart-model': minor
---

Add helpers for KaleidBeat's `#CONDITIONAL` blocks, whose branch is picked from the values of the play:

- `collectConditionalBranches` lists the blocks a control flow reaches and the object lines of every branch. The blocks, nested ones included, are in order of position, those at one position in the order of the file, and keep the tags of the branches around them. `bms.conditionalBlocks` of a resolved chart has the same order.
- `parseConditionalCondition`, `evaluateConditionalCondition`, `selectConditionalBranch` and `findConditionalDefaultBranch` read conditions such as `MISS>=100` and pick a block's branch.
- `settleConditionalTiming` settles the BPM, STOP and SCROLL objects a branch places before its block: those of `#DEFAULT` hold in every branch, the others never.
- `conditionalReversalPaths` and `readConditionalReversalPaths` give the LR2 reversals the branches can reach, which play fingerprints contain (`conditionalReversals`).
- `collectUndrawnControlFlow` lists the lines of these blocks that play by default before any `#RANDOM` / `#SWITCH` draw, and `hasConditionalBlock` tells whether a chart has such a block.
- Each `#EXRANKxx` change in `resolveChart(json).judgeRank.changes` carries its chart `event`, as each volume change does, so a player can tell the branch it belongs to.

A measure length in a branch is ignored when the measure begins before the block, in the default resolution and the fingerprint as in the play. A block at a rounded position, such as `#CONDITIONAL 2.666667` for two thirds of measure 2, is evaluated at the objects it means.
