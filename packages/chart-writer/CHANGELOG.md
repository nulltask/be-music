# @be-music/chart-writer

## 0.8.0

### Minor Changes

- d3ff23f: Add a Bemuse writer: `packBemuseAssets` packs sounds into `.bemuse` chunks and `assets/metadata.json` as the official packer does, and `planBemuseChunks` with `writeBemuseChunkGroup` do the same one chunk at a time from the sizes, and `bemuseChartEntry` / `bemuseSongEntry` compute a music server's chart and song entries (keys, scratch, note count, time-weighted BPM and duration) the way bemuse-indexer does. The sub-artist of an entry is the chart's `#SUBARTIST`, or KaleidBeat's `#MAKER` without one. `bemuseExportSupport` says whether Bemuse can play a chart (BMS in 5K or 7K).
- 1a73e10: Report everything a converted chart loses, not only the losses that change judging. The writers read their output back and compare it with the chart, so a field they do not write is named in a report instead of vanishing.
  
  - `onDiagnostic` has new codes: `control-flow`, `play-mode`, `free-zone`, `potion`, `option`, `sound-file`, `sound-playback`, `text`, `bar-lines`, `object`, `metadata` and `unknown-field`.
  - `bms-stringify` prints the reports to standard error.
  - The absolute TOTAL of a chart stitched from a bmson NONSTOP course is written to BMS as `#TOTAL`, and no longer to bmson as a percentage.
  - An object on a channel no format defines (`AA`) becomes a background note in bmson. It was given a lane, which made it a judged note and changed the play mode.
- 562ff2a: Charts written after an edit, or converted between formats, could play differently from the chart they came from. They now keep:
  
  - every sound stacked at one position on the BGM channel, where all but the last were lost
  - the note that is played where several share a lane and time, with the sounds of the others on the BGM channel where the chart plays them: a bmson tap could become a long note in BMS, a BMS long note with a tap at its start became a tap in bmson, and a Be-Music JSON chart, or a BMS chart with notes added in an editor, was written to BMS with the note of the highest object id and without the sounds of the others
  - the way a note that a long note of its lane covers plays, which the output had as a judged note: from bmson to BMS its sound goes to the background, and from BMS to bmson it is left out
  - the order of the sound channels of an edited bmson chart, which decides the note that is judged where several share a place; the channels followed their first notes
  - the length of `#LNTYPE 2` long notes, whose lines were written on a coarser grid
  - LRX long notes, which became taps in BMS and bmson
  - the source lines and the case of the ids of a `#BASE 62` chart
  - the banner, back image and preview, and edits to them, also between BMS and bmson
  - all digits of BMS numbers, where a very small measure length became 0
  - the timing of two `#STOP`s at one position, which added up in bmson
  - the total length of bmson stops on one pulse, of which only one reached BMS
  - an edited measure length of a bmson chart, whose bar lines stayed where they were
  
  `onDiagnostic` reports two more changes, where a format cannot hold the notes as the chart plays them:
  
  - `layered-note`: the other sounds layered on a note of a bmson chart play in the background in BMS, instead of being lost.
  - `long-note-overlap`: a long note ends one pulse before the next long note of its lane or the tap at its end, and a tap inside it plays in the background. This happens to LRX charts and Be-Music JSON, whose notes under a long note are judged, in BMS and bmson, and to a `#LNTYPE 2` long note that ends where the next note starts, in bmson.
  
  A bmson stop that is not a whole number of 1/192 measures lost its fraction in BMS, and one shorter than that turned into a negative stop. It is now rounded to the nearest whole number of at least 1 and reported as `stop`.
  
  `stringifyBMS` takes `charset`, the encoding the text is written in, and names it on the chart's own `#CHARSET` line. `bms-stringify` passes UTF-8, as a chart that declared Shift_JIS came out garbled.

### Patch Changes

- 4ee40a8: Write `bms.charFile` back as `#CHARFILE`, and compare it when checking that two charts are equivalent.
- 5c0103f: Exporting a bmson chart whose `bga_header` lists one id twice to BMS now takes the last image, the one the player shows. It took the first.
- ddedfa6: An edit could be undone by the text kept from the source file, because the writer took the chart for unchanged: a new value of a BPM, STOP, SCROLL or SPEED object, of the base of the object ids or of a mine's damage was not written to BMS. The writer now compares every field of the chart.
- a1dda08: Write KaleidBeat's headers and `#CONDITIONAL` blocks back, and write a `.bmd` chart in its own dialect with base-62 object IDs.
  
  Write KaleidBeat's bmson fields back as they were read. The objects and sounds they stand for (`conditional_blocks`, `free_zone_channels` and the like) are not written to the root channels as well, and `speed_events` and `judge_rank_events` are not reported as lost.
  
  Convert between BMS and bmson:
  
  - `#LNMODE 4` (HLN) becomes bmson `ln_type` 4, and a bmson `ln_type` or `t` of 4 becomes `#LNMODE 4`.
  - The sound on the end of a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` long note becomes the end sound (`up`) of that note in bmson.
  - A `.bmd` chart's mine damage is written to bmson as read in base 62.
  - `#TARGETHASH` becomes `info.target_hash`.
  - A positive numeric selection BPM (`#DISPLAYBPM`, bmson `info.display_bpm`) is kept in both directions.
  
  Changing the bmson resolution rescales conditional block positions, branch timing events and note endpoints together, and with them KaleidBeat's fields of the document itself (`text_events`, `dummy_notes`, `free_zone_channels` and the like). A long note that would collapse to a tap raises a RangeError.
- ae27db6: Write `#4K`, `#6K` and `#8K` back from `bms.keyMode`, and tell apart two charts that differ only in it. In bmson the lanes of the declared keyboard are packed into a generic keyboard, and a chart with objects outside that keyboard raises a RangeError instead of losing them.
- 1fc3903: A chart with more than about 115,000 BGA events is written as BMS and as bmson. It threw a `RangeError`.
- 7ea0ca7: Write charts with many `#EXWAV` declarations faster: the writer no longer searches the whole list for each declaration.
- de8c42a: Writing an edited chart as BMS puts the `#RANDOM`, `#SWITCH` and `#CONDITIONAL` branches last. A measure length, BPM, STOP, SCROLL or SPEED object of a branch that a later line of the chart replaces is now left out, so that it does not take effect when the file is read again.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.7.1

### Patch Changes

- c11ad5c: Serialize a BMS object line without copying its events, build bmson notes as one object shape, and work out each position's pulse grid once, which makes writing a large chart 12% to 29% faster.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`

## 0.7.0

### Minor Changes

- 9b7a629: `stringifyBmson` now reports the BMS directives bmson has no field for through `onDiagnostic`: `stp` (`#STP` stops), `exrank` (`#EXRANKxx` changes) and `speed` (`SPEED` changes). `stringifyBMS` reports the bmson fields BMS has no form for: `ln-end-sound` (beatoraja's `up`) and `sound-continuation` (`c`). Each message carries the count. The output is unchanged.
- 70dd4e6: `stringifyBMS` and `stringifyBmson` now report conversion losses that change gameplay through `onDiagnostic`, with the new `ChartExportDiagnostic` codes `mine-damage` (a bmson mine damage BMS cannot hold, or a missing one), `total` (a TOTAL the other format's unit cannot express) and `long-note-mode` (long notes of different types under one `#LNMODE`). The output is unchanged; a caller can throw from the handler to refuse a lossy conversion.

### Patch Changes

- e9cb57e: Preserve the later BMS normal-note object at a shared position when resolving or round-tripping charts with source line order.
- eda2023: Converting BMS to bmson now reports what it silently dropped before: a BPM change to a negative or undefined `#BPMxx` (code `bpm`, LR2's reverse scroll) and a STOP without a positive `#STOPxx` (code `stop`, which moves the later notes 1/192 of a measure earlier). bmson can hold neither, so the output still leaves them out, but `onDiagnostic` now says so.
- af62160: Default to BMS LNTYPE 1 when the chart omits the header, matching reference playback.
- be797a5: BMS output writes a slot's `#EXWAVxx` after its `#WAVxx` unless a later `#WAVxx` redefined it, so reading the output back keeps which one wins.
- 624db83: Preserve mine damage when converting BMS to bmson and apply the existing minimum representable BMS damage when exporting a zero-damage bmson mine.
- Updated dependencies: `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.6.3

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-parser@0.7.2`, `@be-music/chart-source@0.8.0`

## 0.6.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/chart-parser@0.7.1`

## 0.6.1

### Patch Changes

- ed67f88: Converting a BMS chart to bmson rounded every object to a fixed 240 pulses per beat, so off-grid notes, BPM changes and BGA cues moved, by up to 400 ms on extreme-BPM gimmick charts. Without a `resolution` option, `stringifyBmson` now picks the least multiple of 240 at which every position and measure boundary lands on a whole pulse, capped at 61,440 (positions past the cap round to it, under 0.5 / 61,440 beat). A bmson source and an explicit `resolution` keep their resolution.
- cd2a0bd: BMS output writes pomu `#SONGxx` definitions back as `#SONGxx`, and `areBMSChartsEquivalent` compares them.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`

## 0.6.0

### Minor Changes

- 31ad44a: Write bmson up flags and per-note long-note types through preserved and canonical output, including edits. Omit playable end-sound entries during lossy BMS conversion instead of creating extra taps.
- e39e54c: Carry ordinary BGA across format conversions instead of dropping it. `stringifyBmson` writes a BMS chart's `#BMPxx` images and `04` / `07` / `06` cues as bmson header and base / layer / POOR events (with `#BMP00` as the initial POOR image), and `stringifyBMS` writes a bmson chart's header and events as `#BMPxx` resources and `04` / `07` / `06` objects. A new `onDiagnostic` option on both reports what the target format cannot represent (layer2 cues, BMS BGA extensions, bmson sequences and conditional layers, layer black transparency, `#POORBGA 1`) instead of losing it silently.
- bcf7edc: Round-trip bmson BGA sequences and event id_set, condition and interval fields, including edited values and canonical output. An event whose source omitted `id` is written without one.
- 3187914: Re-emit opaque bmson annotations on preserved and canonical output, following edited nodes and independent channel slots. Filter reserved keys and invalidate stale annotations after edits.

### Patch Changes

- c314b06: Keep bmson title_image in both preserved and canonical output so title artwork survives round trips.
- 892e72c: Changing bmson output resolution no longer shortens long notes or moves BGA cues. Scale absolute LN endpoints, every BGA event plane and default-resolution barlines consistently; retain millisecond sequence timings and explicit empty barlines. Reject a pulse grid that would turn a positive LN into a tap.
- 32c7fb5: Preserve long bmson resource keys in canonical output and reject BMS export explicitly when two-character IDs cannot represent the chart.
- 1a8aa70: Preserve the effective HDX LONGMODE as ln_type when converting a BMS chart to bmson.
- 7ea3be3: Preserve representable intrinsic slot gain as integer WAVCMD volume in BMS output. Reject lossy percentage conversion and unsupported bmson gain explicitly, including when preservation validation is skipped.
- adfaf40: Write every chart option declaration in order and preserve conditional OPTION programs without duplicating unconditional values. Detect edits to earlier declarations when validating preserved source.
- a69f267: Keep authored generic bmson lane positions in canonical output, including sparse and second-bank keys. Retain consecutive numbering for synthesized generic BMS conversions and reject BMS export that cannot preserve an explicit generic keyboard.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.5.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.5.0

### Minor Changes

- 559897f: Rename the package from `@be-music/stringifier` to `@be-music/chart-writer` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.4.0

### Minor Changes

- 8a051a5: Preserve chart meaning when writing BMS and bmson.
  
  - Write bmson keyboard-mode and scroll-event extensions.
  - Preserve long notes, mines, hidden notes and their lane mappings when converting formats.
  - Write BPM/STOP timing, judge rank, TOTAL and resolution-scaled bar lines in the target format's units.
  - Omit branch headers overridden by later top-level definitions so regenerated files retain their effective values.
  
  Migration: use `stringifyBMS`, `BMSStringifyOptions` and the canonical Be-Music JSON keys. External BMS directives and bmson keys retain their specified spellings.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/chart-parser@0.3.0`, `@be-music/shared-utils@0.4.0`
## 0.3.3

### Patch Changes

- f4dc1c3: Fix `stringifyBms` dropping `#WAVCMD` lines: when an edited chart's header is rewritten, every line in `bms.wavCmds` is now written instead of only the first one.
- 5fcba7b: Fix `stringifyBmson` writing mines as ordinary notes: landmine events (`Dx` / `Ex`) now go to bmson `key_channels` on the lane they sit on and keep their `damage`, instead of landing in `sound_channels` as extra playable lanes.

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/chart-parser@0.2.4`

## 0.3.1

### Patch Changes

- b9922cf: Round-trip beatoraja bmson long-note type extensions (`info.ln_type` and per-note `t`) through JSON and bmson output.
- Updated dependencies: `@be-music/chart-parser@0.2.3`, `@be-music/chart-source@0.2.2`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.3.0

### Minor Changes

- 69f77d1: Add an opt-in `skipPreservationValidation` flag to `stringifyBmsJson` that bypasses the round-trip re-parse + canonical fallback. In-process pipelines that can guarantee the preservation arrays match the JSON (tests, SHA-stable exports) save a parse + diff pass per call. Default behaviour (validate + fallback) is unchanged.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-source@0.2.1`, `@be-music/chart-parser@0.2.2`, `@be-music/chart-model@0.3.1`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`, `@be-music/chart-parser@0.2.1`

## 0.2.0

### Minor Changes

- 632f274: Thread the chart's `#BASE 62` object-ID base through stringify so serialised charts round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/shared-utils@0.1.0`
