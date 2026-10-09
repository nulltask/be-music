# @be-music/parser

## 0.2.4

### Patch Changes

- Updated dependencies [b20fc95]
  - @be-music/chart@0.4.0

## 0.2.3

### Patch Changes

- d235d3d: `decodeBmsText` now implements the full documented encoding-detection pipeline: UTF-16LE / UTF-16BE BOMs are recognized (such charts previously decoded as garbled shift_jis and lost every event), BOM-less files that strictly validate as UTF-8 decode as UTF-8, and remaining files are scored across shift_jis / utf-8 / euc-jp / iso-8859-1 instead of unconditionally falling back to shift_jis.
- a063a01: Preserve beatoraja bmson long-note type extensions in the IR: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- 68f83fb: Accept the real-world control-flow spelling variants `#END IF`, bare `#END`, and `#ELSE IF n` as `#ENDIF` / `#ELSEIF n`. Previously such charts left the `#IF` block unterminated, so a non-matching `#RANDOM` roll silently dropped every line after the misspelled directive.
- 4149806: BMS object data lines (`#mmmcc:data`) are now truncated at the first whitespace character. Trailing text no longer fabricates note events (e.g. `junk` becoming `JU`/`NK` objects) or inflates the position denominator of the legitimate tokens before it.
- Updated dependencies [a063a01]
- Updated dependencies [2184497]
  - @be-music/json@0.2.2
  - @be-music/utils@0.3.0
  - @be-music/chart@0.3.2

## 0.2.2

### Patch Changes

- Updated dependencies [1c2acc4]
  - @be-music/utils@0.2.1
  - @be-music/json@0.2.1
  - @be-music/chart@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [09f8a2b]
  - @be-music/chart@0.3.0

## 0.2.0

### Minor Changes

- 2e34f19: Detect the `#BASE 62` header and decode channel-row IDs case-sensitively under it (`0-9A-Za-z`). Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
  - @be-music/chart@0.2.0
  - @be-music/json@0.2.0
  - @be-music/utils@0.2.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies
  - @be-music/chart@0.1.0
  - @be-music/json@0.1.0
  - @be-music/utils@0.1.0
