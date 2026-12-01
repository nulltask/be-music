---
'@be-music/player-browser': minor
---

Add the `loudnessNormalization` play setting, which plays each chart at one fixed gain that brings its AUTO play mix to −18 LUFS (ReplayGain 2.0), keeping the mix's true peak at −3 dBTP or lower and boosting by +12 dB at most. `loudnessOffsetDb` moves the target by −12 to +12 dB (`LOUDNESS_OFFSET_MAX_DB`) without measuring again. When the setting is omitted, plays run no analysis and sound as before.

While the play loads, the mix is rendered offline through the play's own audio bus, at the rate its samples decoded at, and measured after ITU-R BS.1770 by Be-Music's own meter. A long mix renders in segments side by side, each measured in the shared worker pool as soon as it has rendered, so a two-minute chart analyzes in under a second. The mix is measured before `#VOLWAV`, so one measurement holds at any `#VOLWAV`, and a sample that did not decode is left out of it, as the play leaves it silent. `configureLoudnessMeasurementStore` keeps measurements across page loads, keyed by the mix and the decoded samples.

The play stays on NOW LOADING meanwhile, and its loading progress follows the analysis alongside the BGA preload. The chart waits up to 15 seconds (`loudnessAnalysisWaitMs`) and plays at unity when the analysis fails, is skipped (`PlayScene.skipLoudnessAnalysis`) or runs out of time. The gain is set before the chart starts and stays the same for the whole play. `PlaySceneEvents.loudnessAnalysis` reports the analysis, and the browser console logs each step under the `loudness` scope.
