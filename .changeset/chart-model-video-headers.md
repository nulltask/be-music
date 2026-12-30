---
'@be-music/chart-model': minor
---

Add the rules for the video a chart starts by itself. `resolveChartVideoFile` gives its `#VIDEOFILE` or `#MOVIE`, `resolveVideoFilePlayback` and `resolveVideoFilePosition` say how fast it plays and where it stands at a time of the chart, and `resolveVideoColorDepth` and `reduceVideoColors` apply `#VIDEOCOLORS`. No event is added to the chart, so replays and fingerprints stay as they were.
