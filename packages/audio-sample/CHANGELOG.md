# @be-music/audio-sample

## 0.3.0

### Minor Changes

- 21d8e2d: A sound is found as the browser finds it: a missing `kick.wav` is replaced by `kick.opus` before `kick.mp3`, letter case never matters on a case-sensitive file system, and a file that does not decode is passed over for the next one that does. A damaged Ogg or MP3 file, or an `.m4a`, which Node cannot decode, used to count as decoded and play as silence. `createSampleLoader` takes the chart's folder as `chartFolder` in place of `baseDir`, and `renderSingleSample` accepts one so that sounds loaded one by one share it. A `#SOUNDFONT` is also found in the parent of the chart's folder.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-source@0.11.0`, `@be-music/shared-utils@0.10.0`, `@be-music/audio-synth@0.1.1`

## 0.2.0

### Minor Changes

- 5147e17: Add `synthesizeChartBMDSounds`, which renders the synthesizer sounds of a KaleidBeat `.bmd` chart, or of the BMD stages of a NONSTOP chart, with the chart's or the stage's `#SOUNDFONT`, a given font or the default one, `loadDefaultSoundFontBytes`, which downloads the default font into the user's cache folder on first use, and `resolveBeMusicCacheDir`. The package now depends on `@be-music/audio-synth`.
- 398fc3a: Add `renderChartMIDIFile`, which renders the MIDI file a chart names with `#MIDIFILE`, with the chart's `#SOUNDFONT`, a given font or the default one. When the file or a font cannot be loaded, it reports a warning and gives no sound.

### Patch Changes

- 07be997: A sound file without a single frame turned into one invalid (NaN) sample when it was resampled, which spread to everything computed from the mix, such as the start of a preview. It now stays empty.
- bbf202e: Three kinds of WAV file were silent and now play: `WAVE_FORMAT_EXTENSIBLE` files with PCM or float samples, which many DAWs write for 24 bits, files cut short of the size they declare, and streamed files with an unknown size.
- Updated dependencies: `@be-music/audio-synth@0.1.0`, `@be-music/chart-model@0.14.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.1.0

### Minor Changes

- 3386952: Resolve and decode individual chart samples to stereo PCM with the same fallback and playback modifiers used for offline rendering.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`
