---
'@be-music/player-engine': patch
---

A mine that LR2's ADD MINES adds to a bmson chart now takes 4% of the gauge, as it does on a BMS chart. It took nothing, because a bmson chart's mine states its damage apart from its value and the added mine stated none. The chart's own mines keep their `damage`, 0 when it is left out.

`recordedObjects.mines` takes the `damage` and `silent` of each recorded mine. The mines that ADD MINES puts back into a recorded play deal the damage they were recorded with, so a replay recorded before this change plays back as it was played and as it is judged again.
