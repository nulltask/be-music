# @be-music/chart-parser

## 0.5.0

### Minor Changes

- aea3670: Add `parseBMSBytes` and keep the leading bytes of each `#WAV` file name (`bms.wavNameBytePrefixes`), by which LR2 groups a chart's sounds into families for EXTRA MODE and SP TO DP.

### Patch Changes

- 6903059: Preserve extended bmson resource keys, source-audio slice coordinates and explicit TOTAL units when reading Be-Music JSON for stitched NONSTOP charts.
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [d50aba4]
- Updated dependencies [044639f]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [04deb2a]
  - @be-music/chart-model@0.7.0
  - @be-music/chart-source@0.5.0
  - @be-music/shared-utils@0.6.0

## 0.4.0

### Minor Changes

- 7ecbda2: Rename the package from `@be-music/parser` to `@be-music/chart-parser` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
  - @be-music/chart-model@0.6.0
  - @be-music/chart-source@0.4.0
  - @be-music/shared-utils@0.5.0

## 0.3.0

### Minor Changes

- 4860ab3: Parse BMS and bmson using shared chart semantics and canonical Be-Music JSON names.
  
  - Support explicit RANDOM/SWITCH outcomes with `resolveBMSControlFlowWithDraws` and reject outcomes that do not belong to the chart.
  - Decode EUC-KR Korean charts and honor EUC-KR/CP949 charset declarations.
  - Read BASE declarations anywhere in a BMS file, with the last valid declaration taking precedence.
  - Read bmson keyboard modes, wheel lanes, mines, hidden notes and scroll events with their specified lane mappings.
  - Reuse BPM/STOP keys and support base-62 tables when needed, avoiding overwritten events in large bmson charts.
  - Improve BMS parsing speed while preserving chart content and encoding detection.
  
  Migration: use `parseBMS`, `resolveBMSControlFlow` and `resolveBMSControlFlowWithDraws`. Former Be-Music JSON keys remain accepted on input, with canonical keys taking precedence; external format spellings are unchanged.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/chart-model@0.5.0
  - @be-music/chart-source@0.3.0
  - @be-music/shared-utils@0.4.0
## 0.2.4

### Patch Changes

- Updated dependencies [b20fc95]
  - @be-music/chart-model@0.4.0

## 0.2.3

### Patch Changes

- d235d3d: `decodeBmsText` now implements the full documented encoding-detection pipeline: UTF-16LE / UTF-16BE BOMs are recognized (such charts previously decoded as garbled shift_jis and lost every event), BOM-less files that strictly validate as UTF-8 decode as UTF-8, and remaining files are scored across shift_jis / utf-8 / euc-jp / iso-8859-1 instead of unconditionally falling back to shift_jis.
- a063a01: Preserve beatoraja bmson long-note type extensions in the IR: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- 68f83fb: Accept the real-world control-flow spelling variants `#END IF`, bare `#END`, and `#ELSE IF n` as `#ENDIF` / `#ELSEIF n`. Previously such charts left the `#IF` block unterminated, so a non-matching `#RANDOM` roll silently dropped every line after the misspelled directive.
- 4149806: BMS object data lines (`#mmmcc:data`) are now truncated at the first whitespace character. Trailing text no longer fabricates note events (e.g. `junk` becoming `JU`/`NK` objects) or inflates the position denominator of the legitimate tokens before it.
- Updated dependencies [a063a01]
- Updated dependencies [2184497]
  - @be-music/chart-source@0.2.2
  - @be-music/shared-utils@0.3.0
  - @be-music/chart-model@0.3.2

## 0.2.2

### Patch Changes

- Updated dependencies [1c2acc4]
  - @be-music/shared-utils@0.2.1
  - @be-music/chart-source@0.2.1
  - @be-music/chart-model@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [09f8a2b]
  - @be-music/chart-model@0.3.0

## 0.2.0

### Minor Changes

- 2e34f19: Detect the `#BASE 62` header and decode channel-row IDs case-sensitively under it (`0-9A-Za-z`). Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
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
  - @be-music/shared-utils@0.1.0
