# @be-music/audio-sample

## 0.2.0

### Minor Changes

- d125539: Add `synthesizeChartBMDSounds`, which renders the synthesizer sounds of a KaleidBeat `.bmd` chart, or of the BMD stages of a NONSTOP chart, with the chart's or the stage's `#SOUNDFONT`, a given font or the default one, `loadDefaultSoundFontBytes`, which downloads the default font into the user's cache folder on first use, and `resolveBeMusicCacheDir`. The package now depends on `@be-music/audio-synth`.
- ba62ae5: Add `renderChartMIDIFile`, which renders the MIDI file a chart names with `#MIDIFILE`, with the chart's `#SOUNDFONT`, a given font or the default one. When the file or a font cannot be loaded, it reports a warning and gives no sound.

### Patch Changes

- 3b9eba9: A sound file without a single frame turned into one invalid (NaN) sample when it was resampled, which spread to everything computed from the mix, such as the start of a preview. It now stays empty.
- 562ff2a: Three kinds of WAV file were silent and now play: `WAVE_FORMAT_EXTENSIBLE` files with PCM or float samples, which many DAWs write for 24 bits, files cut short of the size they declare, and streamed files with an unknown size.
- Updated dependencies: `@be-music/audio-synth@0.1.0`, `@be-music/chart-model@0.14.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.1.0

### Minor Changes

- c22a19f: Resolve and decode individual chart samples to stereo PCM with the same fallback and playback modifiers used for offline rendering.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`
