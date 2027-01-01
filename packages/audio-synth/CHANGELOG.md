# @be-music/audio-synth

## 0.1.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.15.0`

## 0.1.0

### Minor Changes

- 5147e17: Add the package, which renders the synthesizer sounds of KaleidBeat `.bmd` charts and MIDI files to stereo PCM with a SoundFont:
  
  - `loadSoundBank` reads the SoundFont (SF2, SF3 or SFe).
  - `renderBMDSound` renders one sound definition of a `.bmd` chart, 6 dB below the synthesizer's output: the headroom KaleidBeat's manual gives synthesized sounds against clipping, exported as `BMD_HEADROOM_DB`.
  - `renderMIDIFile` renders a whole MIDI file, at its own tempo or `rate` times as fast with its pitch unchanged. It yields to the host while it works and stops at 15 minutes (`MIDI_FILE_MAX_SECONDS`).
  - `DEFAULT_SOUND_FONT` describes the GeneralUser GS build Be-Music plays with when a chart names no font. The subpath `@be-music/audio-synth/default-sound-font` exports it without loading the synthesizer.
  - `compressSoundBank` rewrites a SoundFont as an SFe bank of Ogg Vorbis samples the way the default font is built, keeping samples that are already compressed. Given the sound definitions to `keep`, it first removes the presets, zones and samples none of them plays, so the trimmed bank plays them as the whole one did.
  - `soundFontVorbisFFmpegArgs` gives the FFmpeg arguments of that recipe. The Node-only subpath `@be-music/audio-synth/ffmpeg` adds `ffmpegVorbisSampleEncoder` and `compressSoundBankWithFFmpeg`, which run them with FFmpeg's libvorbis.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.14.0`
