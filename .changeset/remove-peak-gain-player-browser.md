---
'@be-music/player-browser': minor
---

Remove the `peakGain` play setting. Use `loudnessNormalization` to even out levels between charts: it measures what the play sounds after the compressors instead of scaling every sample by the loudest one. A host that still passes `peakGain` gets a type error and, at run time, plays at the chart's own level.
