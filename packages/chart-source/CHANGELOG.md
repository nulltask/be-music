# @be-music/chart-source

## 0.11.0

### Minor Changes

- 30654a3: Give every fact of a chart its own section in `BeMusicJSON`, and editing tools a section for their data ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). `preservation` is now only for writing a chart back to its format: without it, a chart plays, judges and hashes the same.
  
  - `metadata.lnMode` is the long-note mode of any chart. It replaces `bms.lnMode` and `bmson.info.lnType`.
  - `resources.scroll`, `resources.speed` and `resources.exRank` replace the tables of those names in `bms`.
  - `idBase` on the chart replaces `bms.base`, and `resolveIdBase` replaces `resolveBMSBase`.
  - `bmson.barLines`, the number of bar lines, replaces `bmson.barlinesSuppressed` and `preservation.bmson.lines`. `0` is an explicit `lines: []`.
  - `bms.wavLines` and `wavLinesAbove` have the order of the `#WAVxx` lines, which LR2 groups sounds by.
  - `lr2LineOrder` on an event has the order of its line where that tells LR2's first note, which the LR2 placement of a NONSTOP course uses.
  - `editor` has what editing tools keep with a chart, by the name of the tool. Add `cloneEditorFields`, which copies it.
- ca4af75: Keep what preparing a chart for play works out apart from what its file says ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). It is in `prepared`, on the chart (`PreparedChart`) and on an event (`PreparedEvent`), and only in memory.
  
  - `prepared.wavGain`, `prepared.wavSourceFormat`, `prepared.wavSynthesis` and `prepared.bmpSourceFormat` replace the tables of those names in `resources`.
  - `prepared.channel26Role`, `prepared.conditionalBlocks` and `prepared.conditionalReversals` replace the fields of those names in `bms`.
  - `event.prepared.conditional` replaces `event.conditional`, and `event.prepared.sampleOffsetSeconds` / `sampleDurationSeconds` replace those in `event.bmson`.
  - Add `isPreparedChart`, which tells such a chart from one that a file can hold.
- 8e7960f: Keep each value of a chart in one place in `BeMusicJSON` ([ADR 0074](https://github.com/nulltask/be-music/blob/devel/docs/adr/0074-be-music-json-layout.md)). A chart had its title, TOTAL and other values in both `metadata` and `bmson.info`, and its object lines in both `preservation.bms.sourceLines` and `objectLines`, so an edit of one copy left the other behind.
  
  - `metadata.rank` and `metadata.total` are objects with the unit of the value: `BeMusicRank` (`index` for `#RANK`, `percent` for a bmson `judge_rank`) and `BeMusicTotal` (`absolute` or `percent`).
  - `metadata.preview` is the preview file of any chart; `bms.preview` and `bmson.info.previewMusic` are gone.
  - `bmson.info` has only what no other format has. Read the title, artist, genre, level, initial BPM, judge rank, TOTAL and image files from `metadata`.
  - `preservation.bms.objectLines`, `bms.option`, `bms.wavCmd`, `bmson.info.totalUnit`, `lrx.level` and the type `BMSObjectLineEntry` are gone. Use `listObjectLinesOutsideControlFlow` of `@be-music/chart-parser`, `bms.options` and `bms.wavCmds`.
- 574710c: Remove `json` from `BeMusicSourceFormat`. A chart written as Be-Music JSON has its events on BMS channels, so its `sourceFormat` is `bms`; as a format of its own it missed every rule that asks for a BMS chart. Replace `createEmptyJSON('json')` with `createEmptyJSON()`.
- ec5d315: Add `event.prepared.lnMode`, the mode a long note of a stitched NONSTOP chart keeps from its stage. Only a chart stitched as BMS has it, and only where its long notes differ in this, such as those of a stage that names LN beside those of one that names no mode.
- 1fbf33b: Add fields for the video headers of old BMS players to `BMSExtensions`: `videoFPS` (`#VIDEOf/s`), `videoDelay` (`#VIDEODLY`), `videoColors` (`#VIDEOCOLORS`) and `movie` (`#MOVIE`), beside `videoFile` (`#VIDEOFILE`).
- 50c9a44: The `format` of Be-Music JSON is now `be-music-json/0.0.0` (`BMS_JSON_FORMAT`). `0.0.0` says that the format is still being defined: its shape may change without the number moving.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.10.0`

## 0.10.0

### Minor Changes

- 0e8ead2: Add `bms.charFile` to `BMSExtensions` for `#CHARFILE`, the chart's POMYU character file (`.chp`).
- f5bfdca: `cloneJSON` copies the warnings of a chart instead of sharing them with the copy. It copies every field of a chart without listing them, so a field added to a chart type is not left out.
  
  Add `cloneEvents`, which copies a list of events as `cloneJSON` copies those of a whole chart, for callers that need only the events.
- 2672737: Hold the branches of KaleidBeat's `#CONDITIONAL` blocks and of its bmson `conditional_blocks`:
  
  - `BeMusicEvent.conditional` tags the objects of each branch, and `bms.conditionalBlocks` (`BMSConditionalBlock`) lists the blocks of a chart resolved with every branch kept.
  - The optional `BMSConditionalBlock.parent` tags the branch around a nested block, and `BMSConditionalBlock.measureLengths` holds the measure lengths a branch sets.
  - `BmsonExtensions.conditional` (`BmsonConditionalBranches`) keeps the blocks of a bmson chart, the objects of the branches other than each block's `default`, and the WAV keys of every branch's sounds. `event.bmson.conditional` marks an object of a `default` branch.
  
  `cloneJSON` copies all of these, and the conditional reversal paths of a chart.
- c5defea: Add fields to `bms` in Be-Music JSON for the commands only KaleidBeat defines: `cnObjs`, `hcnObjs`, `hlnObjs`, the chart's own loading images and system sounds, `songSoundMode`, `bgaOverflow`, `targetHash`, `soundFont` and the `.bmd` marker `bmd`.
  
  Add fields to `event.bmson` for KaleidBeat's bmson fields: `recovery`, the gauge recovery of a potion read from `potion_notes`, and `freeZoneSound`, which marks the BGM object a `free_zone_channels` entry plays at the start of each of its zones.
  
  Add `resources.wavSynthesis` (`WAVSlotSynthesis`), the synthesizer sound of a WAV slot, for charts put together from several, such as a NONSTOP chart.
  
  Keep the selection BPM in `bms.displayBPM`, separate from the playback tempo.
  
  Prepared charts can mark channel 26 as a second scratch, or as the foot pedal of a chart that is not in BMS format, with `bms.channel26Role`. Charts without this field retain automatic pedal detection.
- 0901f3c: Add `bms.keyMode` for the scratchless keyboard a BMS chart declares: `4` or `6` for Qwilight's `#4K` / `#6K` headers, `8` for UE-style `#8K`.
- d3aa024: Add `bmsLineOrder` to `BeMusicMeasure` and to the object entries of `bms.controlFlow`: the order of the line that sets the length of a measure, where a `#RANDOM`, `#SWITCH` or `#CONDITIONAL` branch sets it as well. `cloneJSON` keeps it.

### Patch Changes

- 59f17bb: `bms.wavNameBytePrefixes` of a parsed chart lists only the `#WAV` file names whose text does not tell their first two bytes, which few charts have.
- Updated dependencies: `@be-music/shared-utils@0.9.0`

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
