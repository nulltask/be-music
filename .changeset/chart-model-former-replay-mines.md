---
'@be-music/chart-model': minor
---

Add `keepCoveredMines` to `resolveChart`, which keeps the mines a note takes the place of and all mines that share a position, for a replay recorded with them.

Export `createMineCoverTest`, which tells whether a note leaves no place for a mine.
