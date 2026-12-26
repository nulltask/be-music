---
'@be-music/chart-source': minor
---

Add `BeMusicEvent.conditional` and `bms.conditionalBlocks` (`BMSConditionalBlock`), which tag the objects of each KaleidBeat `#CONDITIONAL` branch and list the blocks of a chart resolved with every branch kept.

Represent an enclosing branch with the optional `BMSConditionalBlock.parent` tag.

Store branch-specific measure lengths in `BMSConditionalBlock.measureLengths`.

Preserve nested branch references, measure lengths and conditional reversal paths when cloning charts.
