# @be-music/chart-source

## 0.5.0

### Minor Changes

- 6903059: Add optional bmson IR source-audio slice coordinates, explicit TOTAL units and resource-key normalization beyond two characters for mixed NONSTOP courses. BMS token normalization remains unchanged.
- aea3670: Add `bms.wavNameBytePrefixes` to the chart JSON: the leading bytes of each `#WAV` file name as the file wrote them, by which LR2 groups a chart's sounds for EXTRA MODE and SP TO DP.

### Patch Changes

- Updated dependencies [04deb2a]
  - @be-music/shared-utils@0.6.0

## 0.4.0

### Minor Changes

- 7ecbda2: Rename the package from `@be-music/json` to `@be-music/chart-source` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [7ecbda2]
  - @be-music/shared-utils@0.5.0

## 0.3.0

### Minor Changes

- 4860ab3: Use canonical uppercase abbreviations in Be-Music types, helpers and JSON keys, including `BeMusicJSON`, `BMSResources`, `createEmptyJSON`, `cloneJSON`, `backBMP`, `initBPM`, `baseBPM`, `exWAV` and `poorBGA`. External BMS and bmson spellings remain unchanged.
  
  - Model bmson mine channels and scroll events, preserving authored scroll events during cloning.
  - Mark control-flow headers overridden by a later top-level definition with `overriddenByLaterHeader`.
  - Avoid allocating replacement strings for already-normalized channels and object keys.
  
  Migration: update consumers of the former type, helper and JSON key spellings. Deprecated long-note and damage fields on hidden-note entries are not interpreted as mines.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/shared-utils@0.4.0
## 0.2.2

### Patch Changes

- a063a01: The IR preserves beatoraja bmson long-note type extensions: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- Updated dependencies [2184497]
  - @be-music/shared-utils@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies [1c2acc4]
  - @be-music/shared-utils@0.2.1

## 0.2.0

### Minor Changes

- 2e34f19: `parseObjectKey` accepts a base parameter so `#BASE 62` object IDs (`0-9A-Za-z`) round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
  - @be-music/shared-utils@0.2.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies
  - @be-music/shared-utils@0.1.0
