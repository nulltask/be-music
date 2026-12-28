---
'@be-music/player-scene-model': minor
---

Add `LibraryChart.availability` and `canStartChart`: a chart that is not a file at hand says whether it can be played (`online`, `trial`, `candidates`, `looking`, `unresolved`, `unavailable` or `unsupported`), and only a chart at hand, an `online` one or a `trial` starts a play. `LibraryChart.unavailableReason` says why an `unavailable` chart is, and tells a missing connection (`offline`) from a release that was withdrawn. `startSystemSound` plays the cancel cue for a chart that cannot start, and none for one whose releases the host shows.

While charts need a connection the player does not have, the library, its levels, favorites, records and sources list the charts at hand first, each group in the sort picked. Recent, difficulty tables, search results and the sorts by the Scoreboard's records keep their order.
