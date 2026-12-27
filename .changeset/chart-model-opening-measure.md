---
'@be-music/chart-model': minor
---

Give the beats before a chart starts. `createBeatAtSecondsResolverFromTimingResolver` takes the second a play starts at: with one below 0, the beats up to the chart's start are negative and run at the header BPM. `TimingResolver.openingBPM` is that BPM where a change on the chart's first beat replaces it.
