---
'@be-music/chart-model': minor
---

Add the chart asset resolution rules the browser player uses, runtime-neutral, so other hosts resolve a chart's assets the same way:

- the folders looked in: `chartAssetLookupFolders`, `chartAssetCandidatesInFolder`
- the sound, image and video names tried in order: `chartAudioPathsInFolder`, `chartImageFallbackPaths` and others
- `isChartVideoPath`, which tells a video by its name. `.m1v` and `.m2v` are videos too, tried after `.mpeg` when a chart's video is not there under its own name.
- resolvers over a host's own file lookup: `resolveChartAssetKey`, `resolveChartAudioKey`, `resolveChartBGAKey`
