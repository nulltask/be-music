---
'@be-music/player-scene-model': patch
---

Fix the max combo of a full combo on charts with `#CONDITIONAL` blocks: the end of the play raised it to the chart's note count, although the branch taken may hold more or fewer notes. It is now the notes the play hit.
