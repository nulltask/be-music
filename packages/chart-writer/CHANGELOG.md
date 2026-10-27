# @be-music/chart-writer

## 0.5.1

### Patch Changes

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

## 0.5.0

### Minor Changes

- 7ecbda2: Rename the package from `@be-music/stringifier` to `@be-music/chart-writer` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
  - @be-music/chart-model@0.6.0
  - @be-music/chart-parser@0.4.0
  - @be-music/chart-source@0.4.0
  - @be-music/shared-utils@0.5.0

## 0.4.0

### Minor Changes

- 4860ab3: Preserve chart meaning when writing BMS and bmson.
  
  - Write bmson keyboard-mode and scroll-event extensions.
  - Preserve long notes, mines, hidden notes and their lane mappings when converting formats.
  - Write BPM/STOP timing, judge rank, TOTAL and resolution-scaled bar lines in the target format's units.
  - Omit branch headers overridden by later top-level definitions so regenerated files retain their effective values.
  
  Migration: use `stringifyBMS`, `BMSStringifyOptions` and the canonical Be-Music JSON keys. External BMS directives and bmson keys retain their specified spellings.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/chart-model@0.5.0
  - @be-music/chart-source@0.3.0
  - @be-music/chart-parser@0.3.0
  - @be-music/shared-utils@0.4.0
## 0.3.3

### Patch Changes

- e8309e8: Fix `stringifyBms` dropping `#WAVCMD` lines: when an edited chart's header is rewritten, every line in `bms.wavCmds` is now written instead of only the first one.
- e66385e: Fix `stringifyBmson` writing mines as ordinary notes: landmine events (`Dx` / `Ex`) now go to bmson `key_channels` on the lane they sit on and keep their `damage`, instead of landing in `sound_channels` as extra playable lanes.

## 0.3.2

### Patch Changes

- Updated dependencies [b20fc95]
  - @be-music/chart-model@0.4.0
  - @be-music/chart-parser@0.2.4

## 0.3.1

### Patch Changes

- a063a01: Round-trip beatoraja bmson long-note type extensions (`info.ln_type` and per-note `t`) through JSON and bmson output.
- Updated dependencies [d235d3d]
- Updated dependencies [a063a01]
- Updated dependencies [68f83fb]
- Updated dependencies [4149806]
- Updated dependencies [2184497]
  - @be-music/chart-parser@0.2.3
  - @be-music/chart-source@0.2.2
  - @be-music/shared-utils@0.3.0
  - @be-music/chart-model@0.3.2

## 0.3.0

### Minor Changes

- 5b3f2f6: Add an opt-in `skipPreservationValidation` flag to `stringifyBmsJson` that bypasses the round-trip re-parse + canonical fallback. In-process pipelines that can guarantee the preservation arrays match the JSON (tests, SHA-stable exports) save a parse + diff pass per call. Default behaviour (validate + fallback) is unchanged.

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

- 2e34f19: Thread the chart's `#BASE 62` object-ID base through stringify so serialised charts round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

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
