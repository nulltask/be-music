# @be-music/json

## 0.2.2

### Patch Changes

- a063a01: The IR preserves beatoraja bmson long-note type extensions: `info.ln_type` and per-note `t` (1: LN, 2: CN, 3: HCN).
- Updated dependencies [2184497]
  - @be-music/utils@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies [1c2acc4]
  - @be-music/utils@0.2.1

## 0.2.0

### Minor Changes

- 2e34f19: `parseObjectKey` accepts a base parameter so `#BASE 62` object IDs (`0-9A-Za-z`) round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
  - @be-music/utils@0.2.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies
  - @be-music/utils@0.1.0
