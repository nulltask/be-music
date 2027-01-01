# @be-music/player-node-audio

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.22.1`

## 0.3.1

### Patch Changes

- 6a9b749: Objects of one `#WAVxx` slot of a KaleidBeat `.bmd` chart whose gates last different times now sound together in the terminal player, as they do in the browser. The later one used to cut the earlier one.
- 6cb734c: The Node audio session picks the same sound files as the browser player, and lists the chart's folder once instead of trying every file name of every sound on disk.
- Updated dependencies: `@be-music/audio-sample@0.3.0`, `@be-music/chart-model@0.15.0`, `@be-music/chart-source@0.11.0`, `@be-music/player-engine@0.22.0`, `@be-music/shared-utils@0.10.0`

## 0.3.0

### Minor Changes

- 5147e17: Play the synthesizer sounds of KaleidBeat `.bmd` charts: the session renders them with a SoundFont before the play and sounds them as it sounds a sample.
- 0d3fedb: Play the MIDI file a chart names with `#MIDIFILE` as background music: the session renders it with a SoundFont before the play and sounds it from the start of the chart. Without the file or a font the chart plays on after a warning.

### Patch Changes

- Updated dependencies: `@be-music/audio-sample@0.2.0`, `@be-music/chart-model@0.14.0`, `@be-music/chart-source@0.10.0`, `@be-music/player-engine@0.21.0`, `@be-music/shared-utils@0.9.0`

## 0.2.11

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.20.0`

## 0.2.10

### Patch Changes

- 3386952: Decode keysounds directly through the audio sample package so Node playback no longer requires the offline chart renderer.
- Updated dependencies: `@be-music/audio-sample@0.1.0`, `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`

## 0.2.9

### Patch Changes

- 1d99037: Play each LRX note with its own volume, balance, rate, sample window and fade-in / fade-out in the terminal player. LRX background sounds that plugout mixes with the keysounds (chain notes, hidden notes and most background columns) play at the keysound volume.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/chart-audio-renderer@0.5.4`, `@be-music/shared-utils@0.8.0`

## 0.2.8

### Patch Changes

- 6505ae8: Fix a BMS stage of a NONSTOP course stitched as bmson playing its keysounds polyphonically: the monophonic retrigger rule now follows each slot's own format.
- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-source@0.8.0`, `@be-music/chart-audio-renderer@0.5.3`, `@be-music/player-engine@0.18.0`

## 0.2.7

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-engine@0.17.0`, `@be-music/chart-audio-renderer@0.5.2`

## 0.2.6

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.16.0`

## 0.2.5

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.1`

## 0.2.4

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`

## 0.2.3

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-engine@0.13.0`, `@be-music/chart-audio-renderer@0.5.1`

## 0.2.1

### Patch Changes

- 4d56ead: Fix clicks at bmson sound-slice boundaries in Node playback: a slice that starts inside its file fades in over 1 ms, and one cut before the file's end rings on past its end while it fades out over 1 ms, so a continuation crossfades with the slice before it. Note timing and slice deduplication are unchanged.
- e241184: Keep bmson slices independent and restart a slice on a later manual trigger without adding overlapping voices for the same slice.
- 2ae5061: Apply PATH_WAV to gameplay sample decoding and diagnostic duration loading so samples stored under the declared directory are found.
- cb68004: Apply authored WAVCMD pitch/sounding-time and EXWAV pan/frequency when preparing realtime samples and active-audio duration diagnostics, using the shared renderer transform.
- 15ab615: Apply per-slot WAVCMD percentage volume and EXWAV attenuation alongside VOLWAV in Node playback. Load EXWAV-only filenames through the same resolver used by duration diagnostics.
- 7fbca06: Apply intrinsic slot gain in realtime Node sample preparation so composed NONSTOP stages retain exact VOLWAV levels.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-audio-renderer@0.5.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.2.0

### Minor Changes

- e47298e: Provide a Node audio adapter for the playback engine: `createNodeAudioSession` loads samples, mixes keysounds and BGM, and plays through `node-web-audio-api`. Export `loadNodeAudioSampleDurations` for optional diagnostics and the PCM sinks through `./audio-sink`.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-audio-renderer@0.4.1`, `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`
