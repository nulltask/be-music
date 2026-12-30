---
'@be-music/player-engine': patch
---

Judge a FREE ZONE (`SF` to `SI`) as one zone when its start and its end are in the `#WHEN` branches of two `#CONDITIONAL` blocks of a BMD chart. With both branches taken, it was judged as two zones of a beat each: an extra POOR for a player who held to the zone, and an extra PGREAT under AUTO. The play now settles the blocks together, as it does for a long note with its ends in two blocks. A replay recorded before is judged as it was.
