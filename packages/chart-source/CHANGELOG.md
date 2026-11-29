# @be-music/chart-source

## 0.9.1

### Patch Changes

- 2a23cb1: Collect a bmson node's unknown fields without allocating when it has none, which makes parsing a large bmson chart about 25% faster. Leave `bmson` unset on a cloned event that has none, so clones share the object shape of parsed events.
- Updated dependencies: `@be-music/shared-utils@0.8.1`

## 0.9.0

### Minor Changes

- e670c0d: `BeMusicJSON.bms` gains `exWAVOverridden`, the slots whose `#EXWAVxx` a later `#WAVxx` redefines, so the later of the two lines wins as in nanasigroove 1.552.
- ef59779: `LRXExtensions.bga` lists an LRX chart's BGA notes with their transforms (`LRXBGACue`) when the BMS BGA channels cannot carry them: source and destination rectangles, colour, blend, rotation, centre, keyframe chains, or layers 203 and 204.
- e082961: `LRXEventExtensions.lane` names the lane of an LRX chain or hidden note that plays in the background, so a chain note can follow the note before it and a hidden note can become its lane's keysound. `LRXEventExtensions.keyVolume` marks a background sound plugout plays at the keysound volume.
- 074fdce: Add LRX as a source format: `sourceFormat: 'lrx'`, the per-note `BeMusicEvent.lrx` values (long-note length, chain flag, volume, pan, frequency, envelope, slice, reverse, damage, recover), the chart-level `BeMusicJSON.lrx` header values, `LRX_TICKS_PER_BEAT`, and the `unsupported-lane-type` / `unsupported-channel` diagnostics. `cloneJSON` copies them.

### Patch Changes

- 720a7a1: Preserve the later BMS normal-note object at a shared position when resolving or round-tripping charts with source line order.
- f09024c: Speed up `cloneJSON` by about three times: cloned events keep the object shapes of parsed events instead of spreading their optional fields in, so the chart editor's edits, which clone the chart, are fast again.
- Updated dependencies: `@be-music/shared-utils@0.8.0`

## 0.8.0

### Minor Changes

- 5f343fc: Add chart diagnostics and per-slot source formats.
  
  - Add a shared chart diagnostic type and allow parsed charts to carry nonfatal warnings.
  - Add the optional `resources.wavSourceFormat` and `resources.bmpSourceFormat` maps, which name the format whose playback and drawing rules a WAV / BMP slot follows where it differs from the chart's `sourceFormat`, and copy them in `cloneJSON`. A NONSTOP chart stitched as bmson uses them to keep its BMS stages' rules.

## 0.7.0

### Minor Changes

- 9d95cea: Add `bms.songText` to `BeMusicJSON`: pomu's `#SONGxx` definitions, kept apart from `resources.text` so they round-trip as written.

## 0.6.0

### Minor Changes

- 88fd196: Preserve the beatoraja bmson up field on source notes and events so LN end keysounds survive document and JSON round trips.
- f0eecc3: Represent bmson pre-play title artwork separately from loading and background images with titleImage metadata.
- b22554c: Represent bmson BGA sequences and conditional event metadata, and deep-clone sequence frames and image-set arrays so edits do not mutate the source chart. `BmsonBGAEvent.id` is now optional so an `id_set`-only event keeps its omitted id.
- 25070fa: Retain opaque bmson node annotations with independently cloned JSON fields, channel ownership and barline metadata. Export helpers for finite JSON copying and scope-specific reserved-key filtering. A value nested deeper than 256 levels is dropped like any other invalid annotation.
- 7fbca06: Add optional resources.wavGain for intrinsic per-slot linear gain, retaining exact composed audio levels through independent chart clones without changing older JSON defaults.
- 76deb67: Retain complete ordered chart option declarations in optional `bms.options` and mark whole-file OPTION programs in control flow. Deep cloning owns the declaration list; the legacy last-value alias remains available.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.7.0`

## 0.5.0

### Minor Changes

- 3f39d5d: Add optional bmson IR source-audio slice coordinates, explicit TOTAL units and resource-key normalization beyond two characters for mixed NONSTOP courses. BMS token normalization remains unchanged.
- 2c0e32c: Add `bms.wavNameBytePrefixes` to the chart JSON: the leading bytes of each `#WAV` file name as the file wrote them, by which LR2 groups a chart's sounds for EXTRA MODE and SP TO DP.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- 309c336: Rename the package from `@be-music/json` to `@be-music/chart-source` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- dfc7a17: Use canonical uppercase abbreviations in Be-Music types, helpers and JSON keys, including `BeMusicJSON`, `BMSResources`, `createEmptyJSON`, `cloneJSON`, `backBMP`, `initBPM`, `baseBPM`, `exWAV` and `poorBGA`. External BMS and bmson spellings remain unchanged.
  
  - Model bmson mine channels and scroll events, preserving authored scroll events during cloning.
  - Mark control-flow headers overridden by a later top-level definition with `overriddenByLaterHeader`.
  - Avoid allocating replacement strings for already-normalized channels and object keys.
  
  Migration: update consumers of the former type, helper and JSON key spellings. Deprecated long-note and damage fields on hidden-note entries are not interpreted as mines.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.4.0`
## 0.2.2

### Patch Changes

- a063a01: The IR preserves beatoraja bmson long-note type extensions: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- Updated dependencies: `@be-music/shared-utils@0.3.0`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.1`

## 0.2.0

### Minor Changes

- 2e34f19: `parseObjectKey` accepts a base parameter so `#BASE 62` object IDs (`0-9A-Za-z`) round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.1.0`
