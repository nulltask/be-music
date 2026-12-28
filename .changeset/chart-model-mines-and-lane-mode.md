---
'@be-music/chart-model': minor
---

Drop a mine on a note or inside a long note, both ends included, and keep one mine per lane and position, the one of the first line as in beatoraja. LR2 and beatoraja play no mine inside a long note; Be-Music kept them, so holding the note set them off. `keepCoveredMines` of `resolveChart` keeps every mine, for a replay recorded with them, and `createMineCoverTest` tells whether a note leaves no place for a mine.

Count mines and invisible notes when deciding between 5, 7, 10 and 14 KEY, as beatoraja does. A chart whose 6th, 7th or 2P lanes hold only such objects now plays in the larger mode, and is no longer shown with those lanes missing.

The play fingerprint changes for the charts either rule affects. The chart fingerprint of a chart with `#RANDOM` or `#SWITCH` also changes when it has mines or invisible notes on the 6 / 7 key or 2P lanes.
