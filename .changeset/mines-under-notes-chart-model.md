---
'@be-music/chart-model': minor
---

`resolveChart` leaves out the mines no player can meet: a mine on a note, or from the start of a long note through its end, and all but one of several at one place, for BMS and bmson alike. LR2 and beatoraja give a lane one object at a time, but Be-Music kept such mines, so holding a long note could set off a mine inside it. Fingerprints do not change. `keepCoveredMines: true` keeps them, for a replay recorded before this, and `createLaneCover` tells whether the notes of a chart take a place on a lane.
