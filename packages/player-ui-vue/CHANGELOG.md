# @be-music/player-ui-vue

## 0.5.1

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.13.1`

## 0.5.0

### Minor Changes

- 50e00ac: Pass `sections` to `BeMusicPreviewSelect` to group charts under sticky headings.

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.13.0`

## 0.4.3

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.12.2`

## 0.4.2

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.12.1`

## 0.4.1

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.12.0`

## 0.4.0

### Minor Changes

- 2667394: `BeMusicChartList` and `BeMusicChartDetails` take the new `bestRecord` and `scoreboard` props, which show clear lamps on the rows and the Scoreboard's summary of the focused chart.
- 6b142f4: Add `BeMusicReadmeDialog`, the Vue wrapper of `<be-music-readme-dialog>`, the one element that had none.

### Patch Changes

- d9a206f: Leave an element its defaults where a prop is not set. Vue wrote 0 or an empty string instead, so `BeMusicPreviewHUD` started at volume 0 without `volume`, `BeMusicPreviewStart` had no mode, and `BeMusicChartScore` had no column length or beat height. A prop set back to `undefined` returns to the default too.
- Updated dependencies: `@be-music/player-ui@0.11.0`

## 0.3.6

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.10.3`

## 0.3.5

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.10.2`

## 0.3.4

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.10.1`

## 0.3.3

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.10.0`

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.9.0`

## 0.3.1

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.8.1`

## 0.3.0

### Minor Changes

- e7926a5: Wrap the chart score element, and follow the README dialog.
  
  - Add the `BeMusicChartScore` wrapper for `<be-music-chart-score>`, with its `layout`, `selection`, `previewing`, `columnBeats`, `beatHeight` and `disabled` props and `onBarSelectionChange`.
  - `BeMusicChartScore`'s `previewing` prop takes a run of bars (`{ first, last }`) as well as one bar.
  - `BeMusicChartDetails` takes `readmeAvailable` in place of `readText`, following `<be-music-chart-details>`: the README shows in the host's dialog instead of under the buttons.

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.8.0`

## 0.2.7

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.7.1`

## 0.2.6

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.7.0`

## 0.2.5

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.6.1`

## 0.2.4

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.6.0`

## 0.2.3

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.5.0`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.4.0`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.3.0`

## 0.2.0

### Minor Changes

- b5c2d3f: Add `@be-music/player-ui-vue`, typed Vue wrappers for the `@be-music/player-ui` Web Components that forward object properties, typed emits and element refs and register the elements before client mount, among them the playfield components (`BeMusicBGA`, `BeMusicLanes`, `BeMusicNotes`, `BeMusicLaneCovers`, `BeMusicJudgeLine`, `BeMusicBombs`, `BeMusicJudgmentDisplay`, `BeMusicPlayfield`) and the preview components (`BeMusicPlaybackControls`, `BeMusicPreviewHUD`, `BeMusicPreviewSelect` with `images` and `courses`, `BeMusicPreviewStart`).

### Patch Changes

- Updated dependencies: `@be-music/player-ui@0.2.0`
