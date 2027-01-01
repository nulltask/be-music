# @be-music/chart-editor

## 0.6.0

### Minor Changes

- 30654a3: Keep the `editor` section of a chart, where tools store their own editing data, through every edit and in Be-Music JSON files.
- 536b59d: `saveJSONFile` refuses a chart prepared for play, such as a stitched NONSTOP course. A file cannot hold what was worked out for it, and it would play differently without that. Save the chart it was made from.

### Patch Changes

- 484df61: `bms-editor` refuses a measure or a position that is not a whole number instead of storing `null` in the chart, and an unknown command is an error with exit code 1.
- 8e7960f: Keep a bmson chart consistent after an edit: the editor sets a value such as the title or TOTAL in `metadata`, its only place, and gives a rank or TOTAL the unit of the chart's format.
- 574710c: Fix long notes missing from a chart started with `createBlankJSON` or `bms-editor init`, on the `5x` / `6x` channels and by `#LNOBJ`, and from its BMS and bmson exports. A blank chart is now a BMS chart (`sourceFormat` `bms`), and a chart file saved earlier with `json` is read as one.
- c72925d: Fix a note added at the place of another one not playing where the chart has several lines for that measure and channel, or a `#RANDOM` branch has one. The added note now counts as the last line of the file, in Be-Music JSON and in the BMS written from it.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/chart-writer@0.9.0`, `@be-music/shared-utils@0.10.0`

## 0.5.0

### Minor Changes

- 0f99973: `bms-editor export` names what the written file cannot hold as the chart has it, on standard error; it only said the chart was exported. `exportChart` passes the same reports to its new `onDiagnostic` option.

### Patch Changes

- c630370: `listNotes` copied the whole chart, its headers and `#WAV` table included, to return some of its events. It copies only the events it returns: listing one measure of a chart with 2,000 notes and 700 keysounds takes about a tenth of the time.
- bbf202e: An exported BMS chart that declares `#CHARSET Shift_JIS` came out garbled, since the file is written as UTF-8. Its `#CHARSET` line now says so.
- a3f5f28: Fix edits that an export lost or changed:
  
  - `set-meta` had no effect on a bmson chart: the export wrote the old title, BPM, level, total and other `info` fields.
  - `set-meta` had no effect on a BMS header with a field of its own, such as `#VOLWAV`, `#LNTYPE` or `#PLAYER`, and wrote a second `#BANNER` line.
  - `set-meta` with an empty value left the old one: `#VOLWAV` kept it, and `#BANNER` or `#WAV01` got a second, empty line. It takes the header out now.
  - `set-meta option` had no effect on a chart that has an `#OPTION` inside control flow. A new one now follows the others, outside the branches, and an empty value takes out those outside the branches.
  - `set-meta` with a `#RANK`, `#TOTAL` or `#DIFFICULTY` that is not a number dropped the one the chart had. It changes nothing now.
  - A chart with a negative initial `#BPM` was saved with `#BPM 130`, even without an edit. `set-meta` takes a negative BPM for a BMS chart too.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/chart-writer@0.8.0`, `@be-music/shared-utils@0.9.0`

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

- 9d95cea: The fast clone path requires `bms.songText`, so a chart from before it is normalized on the slow path.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`, `@be-music/chart-writer@0.6.1`

## 0.4.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/chart-writer@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.4.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`, `@be-music/chart-writer@0.5.1`

## 0.4.0

### Minor Changes

- 309c336: Rename the package from `@be-music/editor` to `@be-music/chart-editor` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/chart-writer@0.5.0`, `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- dfc7a17: Use the canonical Be-Music JSON types and keys. Rename the JSON file helpers to `loadJSONFile`, `saveJSONFile` and `createBlankJSON`; update callers of the former names.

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

- 2e34f19: Surface the chart's `#BASE 62` flag on edits so 62-base object IDs (`0-9A-Za-z`) are preserved. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-writer@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/chart-writer@0.1.0`, `@be-music/shared-utils@0.1.0`
