---
'@be-music/player-engine': patch
---

Scroll `#SPEED` charts as Bemuse and beatoraja 0.9.0 do: the value at the playhead scales the whole lane at once, where notes further up used to be spaced by the value at their own position. The first value holds from the start of the chart instead of being reached by a ramp from 1, and a negative value turns the lane over. A NONSTOP course stitches such stages by rule version 8, which gives a stage its first `#SPEED` from its start and keeps the stages before it at 1. Earlier runs are still rebuilt by the rules they were played on.
