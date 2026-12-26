---
'@be-music/chart-model': minor
---

Expose `detectFootPedal` and `ResolvedChart.footPedalChannel` and distinguish pedal charts in play fingerprints. Use `recordedLaneMode` to restore the lane interpretation of a replay.

Honor the prepared channel 26 role in pedal detection and play fingerprints. A recorded pedal layout still takes precedence during replay playback.

Decide the foot pedal of a chart with `#RANDOM` or `#SWITCH` per outcome and pack the `#4K`, `#6K` and `#8K` lanes inside its branches, so that a play fingerprint matches the chart document it comes from. A chart that declares a keyboard inside a branch leaves the match undecided.

Add `hasFootPedalPath`, which tells whether a chart's path marks channel 17 as a foot pedal. The chart document names a pedal only when an outcome of the chart has one.
