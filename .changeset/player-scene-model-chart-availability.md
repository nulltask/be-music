---
'@be-music/player-scene-model': minor
---

Add `LibraryChart.availability` and `canStartChart`: a chart that is not a file at hand says whether it can be played (`online`, `trial`, `candidates`, `looking`, `unresolved`, `unavailable` or `unsupported`), and only a chart at hand, an `online` one or a `trial` starts a play. `LibraryChart.unavailableReason` says why an `unavailable` chart is. `startSystemSound` plays the cancel cue for a chart that cannot start, and none for one whose releases the host shows.

The offline reason distinguishes a missing connection from a withdrawn release.
