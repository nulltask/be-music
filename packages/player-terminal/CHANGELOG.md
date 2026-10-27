# @be-music/player-terminal

## 0.8.0

### Minor Changes

- 1bb0d6c: Add `--no-end-on-failure`, which keeps judging to the end of the chart after a survival gauge empties instead of ending the play there, for practice.

### Patch Changes

- 9f83406: Use `____` for the That-Which-Must-Not-Be-Named ruleset CLI argument and `????` in replay comparison reports.
- d50aba4: Honor POOR BGA overlay and hidden modes in ANSI and Kitty rendering. Preserve PNG transparency for overlays and keep the normal BGA cache intact when POOR display is disabled.
- Updated dependencies [c9cd278]
- Updated dependencies [54981cd]
- Updated dependencies [a0c2133]
- Updated dependencies [6903059]
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [d50aba4]
- Updated dependencies [044639f]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [5a02c84]
- Updated dependencies [8c5f5a2]
- Updated dependencies [5e62b9b]
- Updated dependencies [7866295]
- Updated dependencies [6fa3e7f]
- Updated dependencies [1a2fe47]
- Updated dependencies [5e62b9b]
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [6859fe3]
- Updated dependencies [aeab492]
- Updated dependencies [e672fc3]
- Updated dependencies [3a3ef79]
- Updated dependencies [96c33a6]
- Updated dependencies [a3717ad]
- Updated dependencies [a22630d]
- Updated dependencies [3508315]
- Updated dependencies [d50aba4]
- Updated dependencies [2314803]
- Updated dependencies [2e5a4bc]
- Updated dependencies [087b585]
- Updated dependencies [087b585]
- Updated dependencies [9586509]
- Updated dependencies [eac5f28]
- Updated dependencies [04deb2a]
  - @be-music/player-engine@0.11.0
  - @be-music/chart-audio-renderer@0.4.1
  - @be-music/chart-model@0.7.0
  - @be-music/chart-parser@0.5.0
  - @be-music/chart-source@0.5.0
  - @be-music/player-node-audio@0.2.0
  - @be-music/shared-utils@0.6.0

## 0.7.0

### Minor Changes

- eee170f: Rename the replay inspection command to `bms-replay` and the recording APIs and modules to replay terminology. Adopt canonical chart and judgment types; the previous command and API spellings are removed.
  
  Rename the package from `@be-music/player-tui` to `@be-music/player-terminal` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [eee170f]
- Updated dependencies [7ecbda2]
  - @be-music/chart-audio-renderer@0.4.0
  - @be-music/chart-model@0.6.0
  - @be-music/chart-parser@0.4.0
  - @be-music/chart-source@0.4.0
  - @be-music/player-engine@0.10.0
  - @be-music/shared-utils@0.5.0

## 0.6.0

### Minor Changes

- 4860ab3: Keep terminal playback, audio previews and chart summaries consistent with the shared chart and player rules.
  
  - Resolve RANDOM/SWITCH outcomes once for both rendered audio and playback.
  - Use the shared lane-mode and scored-note rules, including PMS, FREE ZONE and keyboard modes.
  - Draw scroll gimmicks and negative-BPM reversal consistently, and keep BMP00 as the POOR image unless POORBGA is 2.
  - Preserve detected key-release capabilities across plays in the same terminal process.
  
  Migration: use canonical uppercase-abbreviation TUI and BGA API names.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/chart-audio-renderer@0.3.0
  - @be-music/chart-model@0.5.0
  - @be-music/chart-source@0.3.0
  - @be-music/chart-parser@0.3.0
  - @be-music/player-engine@0.9.0
  - @be-music/shared-utils@0.4.0
## 0.5.1

### Patch Changes

- 7695326: Fix `bms-playlog` rejecting `--` with "unknown option '--'", which broke `pnpm playlog -- <file>`. `--` now ends the options, and every argument after it is read as a file.
- Updated dependencies [d1a5a66]
  - @be-music/player-engine@0.8.0

## 0.5.0

### Minor Changes

- e72aa0c: Add `--ruleset` and `--gauge` to `bms-player`.
  
  `--ruleset <lr2|beatoraja|____>` picks the compat ruleset the engine judges under (default `lr2`) and
  `--gauge <GROOVE|EASY|HARD|DEATH>` picks the gauge (default `GROOVE`, mapped onto each ruleset's own line-up).
  Unknown values are rejected with the list of accepted ones rather than silently falling back. The TUI result block
  prints the SCORE line only for rulesets that define a money score, and now also prints the empty-POOR count.

### Patch Changes

- 465ea3b: Shorten the default POOR / miss BGA display window from 2000 ms to 500 ms, matching real LR2.
  
  LR2 ships `<poorbga>500</poorbga>` in its `config.xml` and its changelog documents 500 ms as the
  miss-BGA default, so the previous 2-second window held the miss layer four times longer than LR2.
  `DEFAULT_POOR_BGA_DISPLAY_SECONDS` is shared by the TUI compositor and the web LR2 scene, so both
  runtimes pick up the corrected timing.
- Updated dependencies [b20fc95]
- Updated dependencies [31888c0]
- Updated dependencies [d5a3d9b]
- Updated dependencies [b20fc95]
- Updated dependencies [e602330]
- Updated dependencies [465ea3b]
- Updated dependencies [face15a]
- Updated dependencies [7406456]
- Updated dependencies [e09a469]
- Updated dependencies [164cad5]
- Updated dependencies [265e69a]
- Updated dependencies [02ed590]
- Updated dependencies [50f4067]
- Updated dependencies [af6e92b]
  - @be-music/chart-model@0.4.0
  - @be-music/player-engine@0.7.0
  - @be-music/chart-audio-renderer@0.2.4
  - @be-music/chart-parser@0.2.4

## 0.4.0

### Minor Changes

- fcba631: Add the `bms-playlog` CLI: reads recorded play-log files (`*.bmplay.json`) and re-derives LR2 / beatoraja / That-Which-Must-Not-Be-Named judgments, EX-SCORE, DJ LEVEL, max combo, money score, and groove gauge from the raw input replay, printing a per-ruleset comparison table (or `--json`).

### Patch Changes

- Updated dependencies
- Updated dependencies [fcba631]
  - @be-music/player-engine@0.6.0

## 0.3.0

### Minor Changes

- 2184497: Make the TUI player work as a Node single executable application (SEA).

  - Gameplay, UI, and BGA-video workers are now spawned from an embedded copy of the SEA bundle (eval workers dispatched by the new `sea-main` entry on a workerData role marker); previously the worker URL resolution threw under SEA and playback silently never started.
  - The CLI entry refuses to start from a worker thread, since inside SEA workers `process.argv[1]` still equals `process.execPath`.
  - `@uwx/libav.js-fat` (video BGA) loads through the SEA-aware optional-module loader, so a `node_modules` directory next to the executable now works.
  - SEA binaries embed `node-web-audio-api` (with its dependency closure, filtered to the target platform's native addon) and `@uwx/libav.js-fat` (filtered to the wasm build actually used at runtime), extracting them once into `~/.be-music/sea-embedded-modules` at startup, so audio playback and video BGA work out of the box; a `node_modules` directory next to the executable still takes precedence.

### Patch Changes

- Updated dependencies [d235d3d]
- Updated dependencies [a063a01]
- Updated dependencies [68f83fb]
- Updated dependencies [bbb99c4]
- Updated dependencies [625fb70]
- Updated dependencies [7610ac7]
- Updated dependencies [6f63485]
- Updated dependencies [ab4e82d]
- Updated dependencies [2184497]
- Updated dependencies [0188031]
- Updated dependencies [cf83cbc]
- Updated dependencies [4149806]
- Updated dependencies [2184497]
  - @be-music/chart-parser@0.2.3
  - @be-music/chart-source@0.2.2
  - @be-music/player-engine@0.5.0
  - @be-music/chart-audio-renderer@0.2.3
  - @be-music/shared-utils@0.3.0
  - @be-music/chart-model@0.3.2

## 0.2.6

### Patch Changes

- Updated dependencies [4f07cfa]
  - @be-music/player-engine@0.4.3

## 0.2.5

### Patch Changes

- Updated dependencies [63e7f81]
  - @be-music/player-engine@0.4.2

## 0.2.4

### Patch Changes

- Updated dependencies [5b3f2f6]
- Updated dependencies [a79b631]
- Updated dependencies [1c2acc4]
  - @be-music/player-engine@0.4.1
  - @be-music/shared-utils@0.2.1
  - @be-music/chart-audio-renderer@0.2.2
  - @be-music/chart-source@0.2.1
  - @be-music/chart-parser@0.2.2
  - @be-music/chart-model@0.3.1

## 0.2.3

### Patch Changes

- Updated dependencies [09f8a2b]
  - @be-music/chart-model@0.3.0
  - @be-music/player-engine@0.4.0
  - @be-music/chart-audio-renderer@0.2.1
  - @be-music/chart-parser@0.2.1

## 0.2.2

### Patch Changes

- Updated dependencies [60df93c]
  - @be-music/player-engine@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [a74533c]
  - @be-music/player-engine@0.3.0

## 0.2.0

### Minor Changes

- 2e34f19: Initial release of the CLI / TUI frontend split out of `@be-music/player-engine`.

  `@be-music/player-terminal` carries the `bms-player` bin, the terminal UI (kitty-graphics renderer, lane-stacking layout, high-speed control), Node worker runtimes, manual input, BGA video decoding, and the `keyboard-diagnostic` / `gameplay-input-diagnostic` entry points.

  Gradual TUI note height is opt-in: notes that span multiple terminal rows render as a vertically-tweened gradient rather than a hard-edged block, so close note pairs read as distinct.

### Patch Changes

- 2e34f19: Carry the BMS `#BANNER` into the chart-selection prompt so the TUI's per-chart banner cell renders the highlighted entry's image instead of falling back to the song-level `#STAGEFILE`.
- e0ac739: TUI input and verdict-plate fixes:

  - Absolute-path arguments now resolve correctly under pure-ESM Node runtimes (`tsx`, `node --import tsx/esm`); the previous `resolveCliPath` slow path silently fell back to `cwd`.
  - POOR / BAD verdict plates no longer pair with the running combo number (would otherwise display `POOR 5` after EMPTY POOR preserves combo).
  - In-play key input is no longer swallowed in the TUI worker-thread engine — `pressedAt` is wall-clock-ms-based so the main-thread input runtime and the worker-thread engine share a comparable clock domain.

- Updated dependencies [2e34f19]
- Updated dependencies [2e34f19]
- Updated dependencies [2e34f19]
- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
- Updated dependencies [e0ac739]
  - @be-music/chart-parser@0.2.0
  - @be-music/chart-model@0.2.0
  - @be-music/player-engine@0.2.0
  - @be-music/chart-audio-renderer@0.2.0
  - @be-music/chart-source@0.2.0
  - @be-music/shared-utils@0.2.0

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies
  - @be-music/chart-audio-renderer@0.1.0
  - @be-music/chart-model@0.1.0
  - @be-music/chart-source@0.1.0
  - @be-music/chart-parser@0.1.0
  - @be-music/shared-utils@0.1.0
