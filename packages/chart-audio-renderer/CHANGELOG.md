# @be-music/chart-audio-renderer

## 0.7.0

### Minor Changes

- 484df61: `bms-audio-render` refuses an unknown option, a missing or invalid value and a third file instead of rendering without them. `--sample-rate 44.1` or `--tail 2s` used to be cut to a number or read as `NaN`.

### Patch Changes

- 21d8e2d: A rendered chart picks the same sound files as the browser player: when `kick.wav` is missing, `kick.opus` comes before `kick.mp3`, a file that does not decode is passed over for the next one that does, and letter case never matters.
- d680fbb: A rendered chart no longer sounds its invisible notes (`#xxx31`-`39` / `41`-`49`, their 24 / 48 KEY lanes and bmson `key_channels`), which AUTO play and the previews keep silent. An invisible note after the last sound no longer lengthens the file either, and a `97` / `98` volume change past a negative-BPM reversal no longer takes effect.
- Updated dependencies: `@be-music/audio-sample@0.3.0`, `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/shared-utils@0.10.0`

## 0.6.0

### Minor Changes

- 5147e17: Render the synthesizer sounds of KaleidBeat `.bmd` charts, and the MIDI file a chart names with `#MIDIFILE`, into the mix. A synthesized sound cuts only an earlier sound of its slot whose gate lasts as long. The MIDI file plays from the start of the chart and at its own tempo.
  
  `--soundfont <path>` (`RenderOptions.soundFontPath`) names the SoundFont for a chart that brings none; without it the default font is downloaded on first use. `RenderOptions.onWarning` reports a MIDI file or a font that could not be loaded.

### Patch Changes

- Updated dependencies: `@be-music/audio-sample@0.2.0`, `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.5.5

### Patch Changes

- 3386952: Use the shared audio sample loader for offline rendering and retain the existing single-sample API.
- Updated dependencies: `@be-music/audio-sample@0.1.0`, `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`

## 0.5.4

### Patch Changes

- 1d99037: Render each LRX note with its own volume, balance, rate, sample window and fade-in / fade-out, instead of the whole sample at full level.
- 703a14b: Speed up chart audio rendering when a keysound requires an alternate file extension or is missing.
- Updated dependencies: `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.5.3

### Patch Changes

- 6505ae8: Fix a BMS stage of a NONSTOP course stitched as bmson rendering its keysounds polyphonically: the monophonic retrigger rule now follows each slot's own format.
- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-parser@0.7.2`, `@be-music/chart-source@0.8.0`

## 0.5.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/chart-parser@0.7.1`

## 0.5.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`

## 0.5.0

### Minor Changes

- cb68004: Apply WAVCMD pitch/sounding-time and EXWAV pan/frequency before output-rate conversion. Expose playbackModifiers on renderSingleSample so realtime Node preparation and offline rendering share PCM behavior.
- 2ae5061: Add a path prefix option to single-sample rendering so Node gameplay can apply the chart's PATH_WAV directory with the shared bare-path fallback rules.

### Patch Changes

- 88fd196: Render paired bmson LN end slices at their authored tails while leaving unmatched or replaced up entries silent.
- 4d56ead: Fix clicks at bmson sound-slice boundaries in offline rendering: a slice that starts inside its file fades in over 1 ms, and one cut before the file's end rings on past its end while it fades out over 1 ms, so a continuation crossfades with the slice before it. Note timing and slice deduplication are unchanged.
- e241184: Render every bmson continuation slice, including a first c=true note, while deduplicating simultaneous uses of the same slice.
- 15ab615: Render EXWAV-only samples and apply WAVCMD volume as a percentage with 100 as unity. Respect EXWAV attenuation bounds, including its silent minimum.
- 7fbca06: Render intrinsic slot gain with the same volume composition as browser and Node playback, preserving exact NONSTOP stage levels through Be-Music JSON.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.4.1

### Patch Changes

- 3f39d5d: Render stitched bmson audio using retained source-slice coordinates and resource identifiers longer than two characters.
- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- 309c336: Rename the package from `@be-music/audio-renderer` to `@be-music/chart-audio-renderer` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- dfc7a17: Render chart audio using the shared chart timing and sample-trigger rules, including parent-folder keysound lookup, valid #VOLWAV ranges and LR2 negative-BPM reversal behavior. Update ogg-opus-decoder to 1.7.5.
  
  Migration: use `renderJSON` and the uppercase-abbreviation API names. Import timing resolvers, sample-trigger helpers and their types from `@be-music/chart-model`; the renderer root exports rendering APIs only, and `@be-music/chart-audio-renderer/triggers` is removed.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/chart-parser@0.3.0`, `@be-music/shared-utils@0.4.0`
## 0.2.4

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/chart-parser@0.2.4`

## 0.2.3

### Patch Changes

- 0188031: Missing, undefined, or undecodable `#WAVxx` references are now silent by default, matching LR2 / beatoraja. The synthesized sine fallback tone is opt-in via `fallbackToneSeconds`.
- Updated dependencies: `@be-music/chart-parser@0.2.3`, `@be-music/chart-source@0.2.2`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-source@0.2.1`, `@be-music/chart-parser@0.2.2`, `@be-music/chart-model@0.3.1`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`, `@be-music/chart-parser@0.2.1`

## 0.2.0

### Minor Changes

- 2e34f19: Honour the chart's `#BASE 62` object-ID base when resolving WAV / BMP slot IDs at playback time, so `#WAVaA` and `#WAVAA` map to distinct samples. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/shared-utils@0.1.0`
