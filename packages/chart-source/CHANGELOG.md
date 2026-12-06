# @be-music/chart-source

## 0.9.1

### Patch Changes

- c11ad5c: Collect a bmson node's unknown fields without allocating when it has none, which makes parsing a large bmson chart about 25% faster. Leave `bmson` unset on a cloned event that has none, so clones share the object shape of parsed events.
- Updated dependencies: `@be-music/shared-utils@0.8.1`

## 0.9.0

### Minor Changes

- be797a5: `BeMusicJSON.bms` gains `exWAVOverridden`, the slots whose `#EXWAVxx` a later `#WAVxx` redefines, so the later of the two lines wins as in nanasigroove 1.552.
- 398f2dd: `LRXExtensions.bga` lists an LRX chart's BGA notes with their transforms (`LRXBGACue`) when the BMS BGA channels cannot carry them: source and destination rectangles, colour, blend, rotation, centre, keyframe chains, or layers 203 and 204.
- 212d164: `LRXEventExtensions.lane` names the lane of an LRX chain or hidden note that plays in the background, so a chain note can follow the note before it and a hidden note can become its lane's keysound. `LRXEventExtensions.keyVolume` marks a background sound plugout plays at the keysound volume.
- f5490bd: Add LRX as a source format: `sourceFormat: 'lrx'`, the per-note `BeMusicEvent.lrx` values (long-note length, chain flag, volume, pan, frequency, envelope, slice, reverse, damage, recover), the chart-level `BeMusicJSON.lrx` header values, `LRX_TICKS_PER_BEAT`, and the `unsupported-lane-type` / `unsupported-channel` diagnostics. `cloneJSON` copies them.

### Patch Changes

- e9cb57e: Preserve the later BMS normal-note object at a shared position when resolving or round-tripping charts with source line order.
- 4ee342f: Speed up `cloneJSON` by about three times: cloned events keep the object shapes of parsed events instead of spreading their optional fields in, so the chart editor's edits, which clone the chart, are fast again.
- Updated dependencies: `@be-music/shared-utils@0.8.0`

## 0.8.0

### Minor Changes

- a15f307: Add chart diagnostics and per-slot source formats.
  
  - Add a shared chart diagnostic type and allow parsed charts to carry nonfatal warnings.
  - Add the optional `resources.wavSourceFormat` and `resources.bmpSourceFormat` maps, which name the format whose playback and drawing rules a WAV / BMP slot follows where it differs from the chart's `sourceFormat`, and copy them in `cloneJSON`. A NONSTOP chart stitched as bmson uses them to keep its BMS stages' rules.

## 0.7.0

### Minor Changes

- cd2a0bd: Add `bms.songText` to `BeMusicJSON`: pomu's `#SONGxx` definitions, kept apart from `resources.text` so they round-trip as written.

## 0.6.0

### Minor Changes

- 31ad44a: Preserve the beatoraja bmson up field on source notes and events so LN end keysounds survive document and JSON round trips.
- c314b06: Represent bmson pre-play title artwork separately from loading and background images with titleImage metadata.
- bcf7edc: Represent bmson BGA sequences and conditional event metadata, and deep-clone sequence frames and image-set arrays so edits do not mutate the source chart. `BmsonBGAEvent.id` is now optional so an `id_set`-only event keeps its omitted id.
- 3187914: Retain opaque bmson node annotations with independently cloned JSON fields, channel ownership and barline metadata. Export helpers for finite JSON copying and scope-specific reserved-key filtering. A value nested deeper than 256 levels is dropped like any other invalid annotation.
- 7ea3be3: Add optional resources.wavGain for intrinsic per-slot linear gain, retaining exact composed audio levels through independent chart clones without changing older JSON defaults.
- adfaf40: Retain complete ordered chart option declarations in optional `bms.options` and mark whole-file OPTION programs in control flow. Deep cloning owns the declaration list; the legacy last-value alias remains available.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.7.0`

## 0.5.0

### Minor Changes

- a82ec63: Add optional bmson IR source-audio slice coordinates, explicit TOTAL units and resource-key normalization beyond two characters for mixed NONSTOP courses. BMS token normalization remains unchanged.
- aba15df: Add `bms.wavNameBytePrefixes` to the chart JSON: the leading bytes of each `#WAV` file name as the file wrote them, by which LR2 groups a chart's sounds for EXTRA MODE and SP TO DP.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- 559897f: Rename the package from `@be-music/json` to `@be-music/chart-source` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- 8a051a5: Use canonical uppercase abbreviations in Be-Music types, helpers and JSON keys, including `BeMusicJSON`, `BMSResources`, `createEmptyJSON`, `cloneJSON`, `backBMP`, `initBPM`, `baseBPM`, `exWAV` and `poorBGA`. External BMS and bmson spellings remain unchanged.
  
  - Model bmson mine channels and scroll events, preserving authored scroll events during cloning.
  - Mark control-flow headers overridden by a later top-level definition with `overriddenByLaterHeader`.
  - Avoid allocating replacement strings for already-normalized channels and object keys.
  
  Migration: update consumers of the former type, helper and JSON key spellings. Deprecated long-note and damage fields on hidden-note entries are not interpreted as mines.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.4.0`
## 0.2.2

### Patch Changes

- b9922cf: The IR preserves beatoraja bmson long-note type extensions: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- Updated dependencies: `@be-music/shared-utils@0.3.0`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.1`

## 0.2.0

### Minor Changes

- 632f274: `parseObjectKey` accepts a base parameter so `#BASE 62` object IDs (`0-9A-Za-z`) round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.1.0`
