---
'@be-music/chart-model': minor
---

Leave out the notes that a long note of their lane covers: those after its start and no later than its end. They were judged beside the long note, so whoever held it missed each of them. In BMS they are dropped with their sounds, as in LR2. In bmson they play in the background, as in beatoraja, and `ResolvedChart.coveredBmsonEvents` lists them. LRX charts and Be-Music JSON keep them.

The note counts and the fingerprints of charts with such notes change. `keepCoveredNotes` of `resolveChart` keeps the notes, for a replay recorded with them.
