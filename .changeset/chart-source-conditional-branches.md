---
'@be-music/chart-source': minor
---

Hold the branches of KaleidBeat's `#CONDITIONAL` blocks and of its bmson `conditional_blocks`:

- `BeMusicEvent.conditional` tags the objects of each branch, and `bms.conditionalBlocks` (`BMSConditionalBlock`) lists the blocks of a chart resolved with every branch kept.
- The optional `BMSConditionalBlock.parent` tags the branch around a nested block, and `BMSConditionalBlock.measureLengths` holds the measure lengths a branch sets.
- `BmsonExtensions.conditional` (`BmsonConditionalBranches`) keeps the blocks of a bmson chart, the objects of the branches other than each block's `default`, and the WAV keys of every branch's sounds. `event.bmson.conditional` marks an object of a `default` branch.

`cloneJSON` copies all of these, and the conditional reversal paths of a chart.
