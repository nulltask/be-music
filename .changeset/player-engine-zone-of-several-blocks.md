---
'@be-music/player-engine': patch
---

Take a FREE ZONE (`SF` to `SI`) of a BMD chart out of play when the `#CONDITIONAL` branches with its start or its end are not taken. A zone with its ends in the `#DEFAULT` branches of two blocks stayed in play when only one of them, or neither, took that branch. That gave an extra POOR, an extra PGREAT under AUTO and a play that ended late, and the chart verification refused the replay. A zone that starts before a block now also ends where the branch taken puts its end, and a tap outside the blocks belongs to the zone of the branch taken instead of the one it was in before. Where two blocks together decide how far a zone goes, such a tap can still belong to the wrong zone or to none. A replay recorded before is judged as it was.
