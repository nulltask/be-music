# @be-music/chart-editor

## 0.4.7

### Patch Changes

- Updated dependencies: `@be-music/chart-writer@0.7.1`, `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`

## 0.4.6

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/chart-writer@0.7.0`, `@be-music/shared-utils@0.8.0`

## 0.4.5

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-parser@0.7.2`, `@be-music/chart-source@0.8.0`, `@be-music/chart-writer@0.6.3`

## 0.4.4

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/chart-parser@0.7.1`, `@be-music/chart-writer@0.6.2`

## 0.4.3

### Patch Changes

- cd2a0bd: The fast clone path requires `bms.songText`, so a chart from before it is normalized on the slow path.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`, `@be-music/chart-writer@0.6.1`

## 0.4.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/chart-writer@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.4.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`, `@be-music/chart-writer@0.5.1`

## 0.4.0

### Minor Changes

- 559897f: Rename the package from `@be-music/editor` to `@be-music/chart-editor` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/chart-writer@0.5.0`, `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- 8a051a5: Use the canonical Be-Music JSON types and keys. Rename the JSON file helpers to `loadJSONFile`, `saveJSONFile` and `createBlankJSON`; update callers of the former names.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/chart-parser@0.3.0`, `@be-music/chart-writer@0.4.0`, `@be-music/shared-utils@0.4.0`
## 0.2.5

### Patch Changes

- Updated dependencies: `@be-music/chart-writer@0.3.3`

## 0.2.4

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/chart-parser@0.2.4`, `@be-music/chart-writer@0.3.2`

## 0.2.3

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.2.3`, `@be-music/chart-source@0.2.2`, `@be-music/chart-writer@0.3.1`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/chart-writer@0.3.0`, `@be-music/shared-utils@0.2.1`, `@be-music/chart-source@0.2.1`, `@be-music/chart-parser@0.2.2`, `@be-music/chart-model@0.3.1`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`, `@be-music/chart-parser@0.2.1`, `@be-music/chart-writer@0.2.1`

## 0.2.0

### Minor Changes

- 632f274: Surface the chart's `#BASE 62` flag on edits so 62-base object IDs (`0-9A-Za-z`) are preserved. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-writer@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/chart-writer@0.1.0`, `@be-music/shared-utils@0.1.0`
