---
'@be-music/chart-model': minor
---

Expose `detectFootPedal` and `ResolvedChart.footPedalChannel` and distinguish pedal charts in play fingerprints. Use `recordedLaneMode` to restore the lane interpretation of a replay.

Honor the prepared channel 26 role in pedal detection and play fingerprints. A recorded pedal layout still takes precedence during replay playback.
