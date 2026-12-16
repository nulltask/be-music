---
'@be-music/player-scene-model': minor
---

Add the rules for the sounds a KaleidBeat chart brings for the screens around its play: `resolveChartSystemSoundPaths` reads `#DECIDEFILE`, `#PLAYSTOPFILE`, the result sound headers and `#SONGSOUNDMODE`; `resolveChartResultSound` picks the result sound (first play, then the verdict's, then the generic one); `replacesThemeSystemSound` and `layerChartSystemSound` say whether a chart's sound replaces the theme's or plays with it; `hasChartSystemSounds` says whether a chart brings any.
