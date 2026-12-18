---
'@be-music/player-scene-model': minor
---

Add `LibraryChart.availability` and `canStartChart`: a chart outside the library says how it is played (`trial`, `candidates`, `looking` or `unresolved`), and only a chart of the library or a `trial` starts a play. `startSystemSound` plays the cancel cue for a chart that cannot start, and none for one whose releases the host shows.
