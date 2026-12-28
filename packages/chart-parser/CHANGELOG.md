# @be-music/chart-parser

## 0.9.0

### Minor Changes

- 09d2f30: Add `applyBMSHeader(json, header, value)`, which sets a BMS header of a parsed chart in the field the parser keeps it in, and `removeBMSHeader(json, header)`, which takes one out.
- 1a73e10: Export `BMSON_HEADER_FIELDS` and `BMSON_OBJECT_FIELDS`, the bmson fields the reader takes as BMS headers and objects.
- 4ee40a8: Read `#CHARFILE` into `bms.charFile`, and move the value out of `metadata.extras` when a legacy Be-Music JSON kept it there.
- 3c5edc5: Add the `conditionalBranches` option to `resolveBMSControlFlowWithDraws`: it keeps the objects of every KaleidBeat `#CONDITIONAL` branch, each tagged with its block and branch, and lists the blocks in `bms.conditionalBlocks`. Nested branches keep the tags of the branches around them, and the measure lengths (channel 02) of a branch stay with it. Be-Music JSON keeps all of this. The conditional reversal paths stay with the default chart and with chart JSON.
  
  Read a bmson chart's KaleidBeat `conditional_blocks`, in order of `y` whatever order the document has them in:
  
  - The sound, key and mine channels, the `bpm_events`, `stop_events` and `scroll_events`, and the KaleidBeat fields of each branch are read as the document's are, and every branch's sounds get WAV slots.
  - The `default` branches play like the chart's own objects. The `conditionalBranches` option adds the other branches, tagged, and lists the blocks as for BMS.
  - Be-Music JSON keeps the other branches in `bmson.conditional`, and reading it back restores them, so an edited chart is written to bmson with every branch once.
  
  Add `resolveUndrawnControlFlow`, which builds the chart a song list shows before any draw: the unconditional content plus the `#DEFAULT` branches of the KaleidBeat `#CONDITIONAL` blocks outside every `#IF` / `#SWITCH`. A chart without `#CONDITIONAL` is returned as it is.
- a1dda08: Read KaleidBeat's `.bmc` commands and its `.bmd` dialect (`parseBMS(text, { bmd: true })`, `parseChart(text, 'bmd')`). The headers are kept in fields of `bms`, which `EXTENSION_HEADER_COMMANDS` and `END_OBJECT_HEADER_COMMANDS` list. `#CONDITIONAL` blocks are kept in `bms.controlFlow`; without the `conditionalBranches` option their first `#DEFAULT` block is played, with an `unsupported-conditional` diagnostic.
  
  Read KaleidBeat's bmson fields, which stay in the document, so a bmson chart is written back with them:
  
  - `ln_type` and a note's `t` of `4` make an HLN. `info.difficulty`, `comment`, `midi_file`, `chara_file`, the loading images, the system sounds, `song_sound_mode`, `options` (with `enable_constant`, `enable_forecast` and `display_invisible`), `target_hash` and `bga.poor_mode` fill what `#DIFFICULTY`, `#COMMENT`, `#MIDIFILE`, `#CHARFILE`, `#LOADINGFILE` … `#TARGETHASH` and `#POORBGA` fill.
  - `text_events`, `judge_rank_events` and `speed_events` become `#TEXTxx`, `#EXRANKxx` and `#SPEEDxx` objects.
  - `potion_notes`, `dummy_notes`, `dummy_mine_notes` and `dummy_potion_notes` become potion and dummy objects on the lanes their `x` names, a potion keeping its exact `recovery` on `event.bmson.recovery`.
  - A zone of `free_zone_channels` on the scratch lane (`x` 8, or 16 for the 2P side) becomes `SG` / `SI` FREE ZONE objects from `y` to `y + l` (one beat without `l`). Zones that overlap or touch on one side are merged, and the entry's `name` sound plays as a BGM object at each zone's start.
  
  Read `#DISPLAYBPM` and numeric bmson `info.display_bpm` as selection metadata.
- ae27db6: Read `#4K`, `#6K` and UE-style `#8K` into `bms.keyMode`, also from Be-Music JSON. `#4K` has priority over `#6K`, as in Qwilight. These lines were dropped because their names start with a digit, so a chart written back lost them. The declared keyboard decides the lane mode, whatever lanes are in use.
- 5be3305: Add the `preserveObjectLines` option to `parseBMS` and `parseBMSBytes`. `false` leaves the object data lines outside control flow out of `preservation.bms`, which only writing the chart back reads, so a listing or a play makes each object once instead of twice. Reading the lines of a BMS file and detecting its encoding also take less time.

### Patch Changes

- 562ff2a: A `#BASE 62` chart read back from Be-Music JSON played the wrong sounds inside `#RANDOM` and `#SWITCH`, as the lowercase ids there were turned into uppercase. They keep their case now.
- ad4c649: Update fflate to 0.8.4, which fixes hangs and crashes on malformed compressed data.
- ee27d23: Fixes v0.21 bmson charts:
  
  - They recovered the gauge far too fast and were judged at the default width: their `total` was read as a percentage and their `judgeRank` was dropped. The `total` is now an absolute TOTAL, as `#TOTAL` is, and `judgeRank` is read as `judge_rank`. The fingerprint of such a chart changes when it has either field.
  - A chart with a `null` in `bpmNotes` or `stopNotes` failed to load. The entry is now skipped, as in a 1.0.0 chart.
- a32fb31: Record the line order of mines (`bmsLineOrder`) where a measure and channel has several lines, so that of two mines at one position the one of the first line counts, as in beatoraja.
- de8c42a: A BPM, STOP, SCROLL or SPEED object in a `#RANDOM` or `#SWITCH` branch took effect even when a later line outside the branch had one at the same position. The parser now records the order of these lines (`bmsLineOrder`), as it does for notes, so that the later line counts, against a `#CONDITIONAL` branch too. The length a branch sets for a measure (`02`) had the same fault and is fixed the same way.
- a11c9be: A header with another character than a space after its name was dropped, such as `#BMP01:movie.wmv`, `#SUBTITLE<SP ANOTHER>` or `#PLAYLEVEL:5`, and an `#ENDIF;` left its block open. They are read where LR2 and beatoraja read them.
  
  Damaged object data keeps its other objects in place: every two characters are a slot, and an unusable character, a space included, reads as `0`, as in LR2. Unusable characters took no slot before, and the data ended at the first space.
  
  Read `#GENLE`, a misspelling, as `#GENRE`, as uBMplay does.
- 877d857: `parseBMSBytes` lists in `bms.wavNameBytePrefixes` only the `#WAV` file names whose text does not tell their first two bytes. It listed every name, which took time to build and to keep for a chart with hundreds of sounds. Use `wavNameBytePrefixOfText` from `@be-music/chart-model` for a name that is not listed.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.8.1

### Patch Changes

- 1b03794: Read BMS STOP definitions as decimal integers and preserve negative initial BPM headers as LR2 does.
- c11ad5c: Sort parsed events measure by measure, and look up a bmson note's bar line from the previous note's before searching, which shortens parsing a large bmson chart.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`

## 0.8.0

### Minor Changes

- 7f6108a: Use `@be-music/chart-parser/core` to parse chart text and bytes without resolving the Node filesystem adapter. The root entry still provides `parseChartFile` and the existing parser exports.
- 398f2dd: The LRX parser reads BGA transforms (`sx`…`dh`, `a` `r` `g` `b`, `bld`, `rot`, `ctr`, `acc`, keyframe `cn`) and layers 203 and 204 into `lrx.bga`, as plugout reads them, and reading Be-Music JSON back keeps them.
- f5490bd: Read LRX charts (plugout4 -ARCADE EDITION-). `parseLRX` / `parseLRXBytes` convert an `.lrs` sequence with its `.lrh` header and `.lrm` BGA file onto BMS channels, keeping the LRX note and header values; `resolveLRXHeaderPath` and `resolveLRXMoviePath` name the files beside the `.lrs`. `parseChartFile` reads `.lrs` files with their siblings, and Be-Music JSON keeps the LRX values on a round trip.
- 880f8c2: Read Nanasi Groove 2 `.n2s` charts (Toy Musical 3). `parseN2SBytes` opens the encrypted "ZEXA" container and parses the PMS file inside as `parseBMSBytes` would; `readN2SArchive` lists a container's files and `isN2SArchive` recognizes one. `parseChartFile` dispatches `.n2s` files to it. The package now depends on `fflate` for the container's zlib streams.

### Patch Changes

- 71e61f9: Speed up BMS parsing by reducing allocations when reading object lines and scanning for WAV headers.
- e9cb57e: Preserve the later BMS normal-note object at a shared position when resolving or round-tripping charts with source line order.
- be797a5: A `#WAVxx` after a slot's `#EXWAVxx` now redefines it, as nanasigroove 1.552 does: the later line wins, also across control flow, where the two now share one definition. Before, a valid `#EXWAVxx` always won.
- d486332: Use only the last active BMS LNOBJ declaration as the long-note end marker. This can change the notes and fingerprint of charts with repeated declarations.
- 212d164: An LRX chain or hidden note records its lane in `lrx.lane`. Background sounds outside plugout's BGM mixer group (all but the BGM columns' notes with a non-zero `dmg`) are flagged `lrx.keyVolume`. Reading Be-Music JSON back keeps both. An LRX chain note with no note before it on its lane is a judged lane note, as plugout judges it.
- f45dc22: Speed up LRX parsing and read the chart’s video path from the header when available.
- 4ee342f: Speed up everything that compares or walks a parsed chart's events, such as sorting and timing: events read from BMS, bmson and Be-Music JSON now share the object shapes of the parser's plain events again. Optional fields such as `bmsLineOrder` and `bmson` were spread in, which gave the events several hidden classes and made event comparisons up to three times slower.
- 47aa2cd: Reduce BMS parsing work by building events directly from their object streams and checking header overrides only when branch headers are pending.
- Updated dependencies: `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.7.2

### Patch Changes

- a15f307: Report nonfatal chart warnings, and keep a positive `#STOPxx` over a later zero or negative one.
  
  - Report nonfatal warnings when reading legacy bmson or a chart with an unknown or malformed mode hint.
  - A zero or negative `#STOPxx` no longer replaces a positive definition of the same ID made earlier in the file, as in LR2, which stores only values above 0.
- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-source@0.8.0`

## 0.7.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`

## 0.7.0

### Minor Changes

- cd2a0bd: Read pomu `#SONGxx`, the obsolete name of `#TEXTxx`, into `bms.songText`, including inside `#RANDOM` / `#SWITCH` branches and with base-62 keys. Older Be-Music JSON that kept `#SONGxx` in `metadata.extras` is moved into it on load.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`

## 0.6.0

### Minor Changes

- 31ad44a: Read boolean bmson up fields and retain them through Be-Music JSON so consumers can distinguish LN end sounds from ordinary taps.
- c314b06: Read and preserve bmson info.title_image, including through Be-Music JSON normalization.
- bcf7edc: Preserve beatoraja bmson BGA sequences, end markers and conditional image sets through raw input and Be-Music JSON normalization, including events with no ordinary image id, which keep the id absent instead of reading it as `0`.
- 3187914: Preserve nonexecuted bmson fields on valid normalized root, info, channel, note, timing and BGA nodes, including hidden-note damage, through Be-Music JSON without changing playback semantics.

### Patch Changes

- 515407d: Reject null, malformed and unsupported bmson versions before interpreting chart data, and support stable 1.0.0 with optional SemVer build metadata. Read a missing-version legacy v0.21 chart by converting its fields and timing as Bemuse does, instead of treating it as the modern format; a missing version on a chart with only 1.0.0 fields is rejected as ambiguous.
- 32c7fb5: Retain every bmson sound, key and mine channel and every distinct BPM, STOP and SCROLL value beyond the two-character BMS key capacity; preserve long keys through Be-Music JSON reloads.
- 8926505: Read nanasi `#EXBPMxx` as an alias of `#BPMxx`. Channel `08` tempo changes that only `#EXBPMxx` defined were dropped as undefined references, so such charts kept the previous tempo. The alias is stored and written back as `#BPMxx`, follows the file-order rule for its index and applies inside control-flow branches; Be-Music JSON that kept it in `metadata.extras` migrates into `resources.bpm` unless `#BPMxx` defines the index.
- 7ea3be3: Validate and preserve optional intrinsic sample gain through Be-Music JSON round trips, including case-sensitive base-62 slot ids.
- adfaf40: Preserve repeated OPTION declarations and their vendor arguments instead of retaining only the last line. Resolve conditional and unconditional declarations in original order, and retain the ordered program through Be-Music JSON.
- a69f267: Use the shared generic lane table for `generic-Nkeys` bmson with 1–70 keys. Out-of-range or malformed `generic-` hints are read as unknown hints (`beat-7k` where the lanes fit, as beatoraja does) instead of clamping them or routing extra columns into unrelated channel families.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.5.0

### Minor Changes

- aba15df: Add `parseBMSBytes` and keep the leading bytes of each `#WAV` file name (`bms.wavNameBytePrefixes`), by which LR2 groups a chart's sounds into families for EXTRA MODE and SP TO DP.

### Patch Changes

- a82ec63: Preserve extended bmson resource keys, source-audio slice coordinates and explicit TOTAL units when reading Be-Music JSON for stitched NONSTOP charts.
- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- 559897f: Rename the package from `@be-music/parser` to `@be-music/chart-parser` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- 8a051a5: Parse BMS and bmson using shared chart semantics and canonical Be-Music JSON names.
  
  - Support explicit RANDOM/SWITCH outcomes with `resolveBMSControlFlowWithDraws` and reject outcomes that do not belong to the chart.
  - Decode EUC-KR Korean charts and honor EUC-KR/CP949 charset declarations.
  - Read BASE declarations anywhere in a BMS file, with the last valid declaration taking precedence.
  - Read bmson keyboard modes, wheel lanes, mines, hidden notes and scroll events with their specified lane mappings.
  - Reuse BPM/STOP keys and support base-62 tables when needed, avoiding overwritten events in large bmson charts.
  - Improve BMS parsing speed while preserving chart content and encoding detection.
  
  Migration: use `parseBMS`, `resolveBMSControlFlow` and `resolveBMSControlFlowWithDraws`. Former Be-Music JSON keys remain accepted on input, with canonical keys taking precedence; external format spellings are unchanged.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/shared-utils@0.4.0`
## 0.2.4

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.4.0`

## 0.2.3

### Patch Changes

- b2c4f9b: `decodeBmsText` now implements the full documented encoding-detection pipeline: UTF-16LE / UTF-16BE BOMs are recognized (such charts previously decoded as garbled shift_jis and lost every event), BOM-less files that strictly validate as UTF-8 decode as UTF-8, and remaining files are scored across shift_jis / utf-8 / euc-jp / iso-8859-1 instead of unconditionally falling back to shift_jis.
- b9922cf: Preserve beatoraja bmson long-note type extensions in the IR: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- 4d5a89e: Accept the real-world control-flow spelling variants `#END IF`, bare `#END`, and `#ELSE IF n` as `#ENDIF` / `#ELSEIF n`. Previously such charts left the `#IF` block unterminated, so a non-matching `#RANDOM` roll silently dropped every line after the misspelled directive.
- cdc42a1: BMS object data lines (`#mmmcc:data`) are now truncated at the first whitespace character. Trailing text no longer fabricates note events (e.g. `junk` becoming `JU`/`NK` objects) or inflates the position denominator of the legitimate tokens before it.
- Updated dependencies: `@be-music/chart-source@0.2.2`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-source@0.2.1`, `@be-music/chart-model@0.3.1`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`

## 0.2.0

### Minor Changes

- 632f274: Detect the `#BASE 62` header and decode channel-row IDs case-sensitively under it (`0-9A-Za-z`). Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/shared-utils@0.1.0`
