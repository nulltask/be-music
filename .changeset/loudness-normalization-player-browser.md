---
'@be-music/player-browser': minor
---

Add the `loudnessNormalization` play setting, which plays each chart at one fixed gain that brings its AUTO play mix to −18 LUFS (ReplayGain 2.0), keeping the mix's true peak at −3 dBTP or lower and boosting by +12 dB at most. While the play loads, the mix is rendered offline through the play's own audio bus and measured with ffmpeg.wasm's `loudnorm`. The chart waits up to 15 seconds (`loudnessAnalysisWaitMs`), and the play falls back to unity when the analysis fails, is skipped (`PlayScene.skipLoudnessAnalysis`) or runs out of time. `PlaySceneEvents.loudnessAnalysis` reports the analysis, and `configureLoudnessMeasurementStore` keeps measurements across page loads, keyed by the mix and the decoded samples. The gain is set before the chart starts and stays the same for the whole play. When the setting is omitted, plays run no analysis and sound as before.
