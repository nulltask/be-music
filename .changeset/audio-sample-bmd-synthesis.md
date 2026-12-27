---
'@be-music/audio-sample': minor
---

Add `synthesizeChartBMDSounds`, which renders the synthesizer sounds of a KaleidBeat `.bmd` chart, or of the BMD stages of a NONSTOP chart, with the chart's or the stage's `#SOUNDFONT`, a given font or the default one, `loadDefaultSoundFontBytes`, which downloads the default font into the user's cache folder on first use, and `resolveBeMusicCacheDir`. The package now depends on `@be-music/audio-synth`.
