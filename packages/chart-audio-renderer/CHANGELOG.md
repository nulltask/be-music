# @be-music/chart-audio-renderer

## 0.4.1

### Patch Changes

- 6903059: Render stitched bmson audio using retained source-slice coordinates and resource identifiers longer than two characters.
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [d50aba4]
- Updated dependencies [044639f]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [04deb2a]
  - @be-music/chart-model@0.7.0
  - @be-music/chart-parser@0.5.0
  - @be-music/chart-source@0.5.0
  - @be-music/shared-utils@0.6.0

## 0.4.0

### Minor Changes

- 7ecbda2: Rename the package from `@be-music/audio-renderer` to `@be-music/chart-audio-renderer` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
  - @be-music/chart-model@0.6.0
  - @be-music/chart-parser@0.4.0
  - @be-music/chart-source@0.4.0
  - @be-music/shared-utils@0.5.0

## 0.3.0

### Minor Changes

- 4860ab3: Render chart audio using the shared chart timing and sample-trigger rules, including parent-folder keysound lookup, valid #VOLWAV ranges and LR2 negative-BPM reversal behavior. Update ogg-opus-decoder to 1.7.5.
  
  Migration: use `renderJSON` and the uppercase-abbreviation API names. Import timing resolvers, sample-trigger helpers and their types from `@be-music/chart-model`; the renderer root exports rendering APIs only, and `@be-music/chart-audio-renderer/triggers` is removed.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/chart-model@0.5.0
  - @be-music/chart-source@0.3.0
  - @be-music/chart-parser@0.3.0
  - @be-music/shared-utils@0.4.0
## 0.2.4

### Patch Changes

- Updated dependencies [b20fc95]
  - @be-music/chart-model@0.4.0
  - @be-music/chart-parser@0.2.4

## 0.2.3

### Patch Changes

- 0188031: Missing, undefined, or undecodable `#WAVxx` references are now silent by default, matching LR2 / beatoraja. The synthesized sine fallback tone is opt-in via `fallbackToneSeconds`.
- Updated dependencies [d235d3d]
- Updated dependencies [a063a01]
- Updated dependencies [68f83fb]
- Updated dependencies [4149806]
- Updated dependencies [2184497]
  - @be-music/chart-parser@0.2.3
  - @be-music/chart-source@0.2.2
  - @be-music/shared-utils@0.3.0
  - @be-music/chart-model@0.3.2

## 0.2.2

### Patch Changes

- Updated dependencies [1c2acc4]
  - @be-music/shared-utils@0.2.1
  - @be-music/chart-source@0.2.1
  - @be-music/chart-parser@0.2.2
  - @be-music/chart-model@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [09f8a2b]
  - @be-music/chart-model@0.3.0
  - @be-music/chart-parser@0.2.1

## 0.2.0

### Minor Changes

- 2e34f19: Honour the chart's `#BASE 62` object-ID base when resolving WAV / BMP slot IDs at playback time, so `#WAVaA` and `#WAVAA` map to distinct samples. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
  - @be-music/chart-parser@0.2.0
  - @be-music/chart-model@0.2.0
  - @be-music/chart-source@0.2.0
  - @be-music/shared-utils@0.2.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies
  - @be-music/chart-model@0.1.0
  - @be-music/chart-source@0.1.0
  - @be-music/chart-parser@0.1.0
  - @be-music/shared-utils@0.1.0
