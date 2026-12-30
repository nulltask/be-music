---
'@be-music/chart-model': minor
---

`openChartFolder` finds the files a chart names in its folder on disk, by the same rules as `resolveChartAssetKey`, `resolveChartAudioKey` and `resolveChartBGAKey`, so the Node hosts no longer keep rules of their own. A sound is now also looked for as `.oga`, after `.ogg`.
