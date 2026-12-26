---
'@be-music/chart-model': minor
---

Add KaleidBeat `#CONDITIONAL` helpers: `collectConditionalBranches`, which lists the blocks a control flow reaches and the object lines of every branch, and `parseConditionalCondition`, `evaluateConditionalCondition`, `selectConditionalBranch` and `findConditionalDefaultBranch`, which read conditions such as `MISS>=100` and pick a block's branch from the play's values.

Collect nested blocks in evaluation order and keep their enclosing branch tags.

Add `conditionalReversalPaths` and `readConditionalReversalPaths` to bind reachable LR2 reversals to play fingerprints.

Ignore a measure length in a branch when the measure begins before the block, in the default resolution and the fingerprint as in the play.

Add `settleConditionalTiming`, which settles the BPM, STOP and SCROLL objects a branch places before its block: those of `#DEFAULT` hold in every branch, the others never. The reversal paths follow it.

Evaluate a block written at a rounded position, such as `#CONDITIONAL 2.666667` for two thirds of measure 2, at the objects it means. Those objects were ahead of the block, so a play never brought in the ones of the branch it took.
