# @be-music/skin-beatoraja

## 0.5.0

### Minor Changes

- b56b8dc: Add HCN timer ID helpers and deterministic score, HCN, and POMYU character timer transitions so skins can animate rank thresholds, changing holds, character reactions, and music completion.
- 22a24ff: Carry optional emptyPoor counts in score inputs and judgedPoor in result facts. Show MISS and combined miss numbers separately from note POORs, avoiding double counting when an LR2 result folds empty POORs into its displayed count.
- bc66e1b: Add resolveBeatorajaGaugeTypeOps and use it for play and result gauge-frame conditions. HARD and course survival gauges now select the hard frame, and the EX condition follows beatoraja’s gauge classes, including EASY and ASSIST-EASY.
- 94911ea: Expose the skin's loading timing fields in typed headers and retain them during Lua header extraction so the browser can honor authored loading and READY intervals.
- 08820b0: Add resolveBeatorajaOptionIndex for shared LN mode, HS-FIX and clear-lamp image indices so image refs and Lua event_index display the same selected options and records.
- 02915a8: Add `BEATORAJA_OP.CONSTANT` (400) and `resolveBeatorajaConstantOps`, which lights it while the player's Visual CONSTANT setting is on, as beatoraja's `BooleanPropertyFactory` does.
- 6c4364b: Discover the optional `playStop` system sound in dropped themes.
- b02125e: Add `resolveBeatorajaOptionButton` and `resolveBeatorajaPlayOptionIndex`: the select screen's option buttons step the play options and their labels read them, as beatoraja does. The RANDOM 1P / 2P buttons (42 / 43) step through beatoraja 0.8.9's ten lane options in its order for the play mode passed in (`BeatorajaOptionButtonMode`: `Random.OPTION_GENERAL`, or `Random.OPTION_PMS` for PMS), and the automatic display-timing button (75) switches the automatic judge-timing mode between OFF and beatoraja's calibration, reading LR2's modes as off (#777).
  Report START BPM HS-FIX with beatoraja's original option index, show the judge display timing on number 12, and show the player's LN MODE on the LNMODE image where the chart leaves its long-note mode undefined.
- 94f9c9e: Resolve beatoraja's replay slot ops (196-198, 1196-1208) on the select and result screens and the replay buttons (19, 316-318), and pick a theme's `resultclose` / `course_close` sounds instead of taking `resultclose.wav` as the generic result jingle.
- ee73340: New `resolveBeatorajaSeekTimers`: the timers a play skin changes when the play seeks — every running timer but the scene's stops, the rhythm timer starts again, and the full gauge and each side's end of the notes start once when the second sought is past them.

### Patch Changes

- 77c3255: Stop the GAUGE_MAX timer when the gauge drops below its actual maximum and restart it on each return to full, so skin effects follow the current gauge instead of remaining active for the rest of the play.
- 3844df0: Restore delayed Lua draw predicates such as WMII_FHD lasers and key flashes by exposing `os.clock()` in seconds from the host-provided scene clock.
- cbdf342: JSON skins load faster: `relaxBeatorajaJSON` copies the untouched runs between its edits as slices instead of rebuilding the text one character at a time, and returns well-formed JSON unchanged, about 2.3× faster on the bundled play skin.
- Updated dependencies [c9cd278]
- Updated dependencies [54981cd]
- Updated dependencies [a0c2133]
- Updated dependencies [5a02c84]
- Updated dependencies [5a02c84]
- Updated dependencies [8c5f5a2]
- Updated dependencies [5e62b9b]
- Updated dependencies [7866295]
- Updated dependencies [c05c4ac]
- Updated dependencies [d85f336]
- Updated dependencies [6fa3e7f]
- Updated dependencies [1a2fe47]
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
- Updated dependencies [9f83406]
- Updated dependencies [3a3ef79]
- Updated dependencies [6c4364b]
- Updated dependencies [908800a]
- Updated dependencies [a22630d]
- Updated dependencies [b02125e]
- Updated dependencies [a252944]
- Updated dependencies [94f9c9e]
- Updated dependencies [087b585]
- Updated dependencies [eac5f28]
- Updated dependencies [04deb2a]
- Updated dependencies [9f83406]
- Updated dependencies [6c4364b]
- Updated dependencies [2539f4d]
- Updated dependencies [488b4b7]
- Updated dependencies [29b5c96]
- Updated dependencies [9cd50d4]
- Updated dependencies [b18d5f8]
  - @be-music/player-engine@0.11.0
  - @be-music/player-scene-model@0.3.0
  - @be-music/skin-lr2@0.4.0
  - @be-music/shared-utils@0.6.0

## 0.4.0

### Minor Changes

- eee170f: Use `BeatorajaChartTextInput`, `resolveBeatorajaChartText`, and chart fields for scene text inputs. Adopt canonical replay and judgment models while preserving beatoraja format keys and operation identifiers.
  
  Rename the package from `@be-music/beatoraja-skin` to `@be-music/skin-beatoraja` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [7ecbda2]
  - @be-music/skin-lr2@0.3.0
  - @be-music/player-engine@0.10.0
  - @be-music/player-scene-model@0.2.0
  - @be-music/shared-utils@0.5.0

## 0.3.0

### Minor Changes

- 4860ab3: Provide `@be-music/skin-beatoraja/scene` with deterministic resolvers for select, decide, play, result and course screens, including numbers, text, options, timers, graphs, offsets and system sounds.
  
  - Extend named skin IDs for course constraints, stages, random-course bars, folder statistics and note density.
  - Resolve skin fallback consistently across That-Which-Must-Not-Be-Named, PMS and keyboard modes, and expose the selected fallback variant.
  - Match beatoraja's rank, main BPM, lane-cover and LIFT values, including per-mille cover readouts.
  - Load Lua skins without unnecessary console output.
  
  Migration: use the canonical uppercase-abbreviation API names. Resolve clear lamps with `@be-music/player-engine/ruleset` and map them with `beatorajaClearLampOp`; `computeClearLampOp` is removed.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/skin-lr2@0.2.0
  - @be-music/player-engine@0.9.0
  - @be-music/player-scene-model@0.1.0
  - @be-music/shared-utils@0.4.0
## 0.2.0

### Minor Changes

- 7406456: Run the selected gauge through the active compat ruleset instead of a hardcoded LR2 groove curve.
  
  `PlayerOptions.gauge` now picks a gauge out of the ruleset's own line-up (LR2 `GROOVE` / `EASY` / `HARD` / `EX-HARD` /
  `DEATH`, beatoraja `NORMAL` / `ASSIST-EASY` / `EASY` / `HARD` / `EX-HARD` / `HAZARD`, That-Which-Must-Not-Be-Named `NORMAL` / `EASY` /
  `ASSISTED-EASY` / `HARD` / `EX-HARD`) and the engine runs that gauge's real curve — per-judge deltas, TOTAL scaling,
  guts softening, death border, and the survival-vs-threshold clear rule. Previously the picker was cosmetic: HARD
  rendered red but ran GROOVE's numbers and reported CLEARED at 2 %.
  
  Consequences:
  
  - `PlayerSummary.gauge` gains `survival` and `failedMidPlay`, and its `type` widens from the LR2-only union to the
    ruleset-scoped gauge id.
  - The LR2 `#TOTAL` default is now LR2's note-count formula (`LR2_bmsload.cpp`) rather than a flat 160.
  - `@be-music/player-engine/core/groove-gauge` keeps only `GrooveGaugeType` / `GrooveGaugeJudgeKind`; the gauge state helpers
    (`createGrooveGaugeState`, `applyGrooveGaugeJudge`, `applyGrooveGaugeRawDelta`, `isGrooveGaugeCleared`) are removed
    in favour of the ruleset's `RulesetGauge`.
  - `beatorajaGaugeModeFromString` and `computeClearLampOp` accept every ruleset's gauge id, so beatoraja skins show the
    ASSIST-EASY and EX-HARD lamps instead of collapsing them onto NORMAL.

## 0.1.2

### Patch Changes

- Updated dependencies [2184497]
  - @be-music/shared-utils@0.3.0

## 0.1.1

### Patch Changes

- 5b3f2f6: Cache a `BeatorajaPathIndex` per source map (WeakMap-keyed) that groups files by lowercased parent directory. `expandBeatorajaWildcard` used to walk every key in the source map and re-run `path.toLowerCase()` + `lastIndexOf('/')` per call — once per `source[]` entry in `bundleBeatorajaSources`. Now resolves in `O(filesInTargetDir)` via the precomputed directory bucket. `describeMissingWildcardDirectory` shares the same index instead of running two more full scans.
- Updated dependencies [1c2acc4]
  - @be-music/shared-utils@0.2.1

## 0.1.0

### Minor Changes

- 09f8a2b: Initial release: a renderer-independent parser and normalizer for beatoraja's JSON and Lua skin formats.

  Covers the 2-phase Lua evaluation contract (`skin_config = nil` → header → populated `main()`) on a Fengari sandbox, `if` / `values` flattening, `*` wildcard / `filepath[]` overrides, case-insensitive asset lookup, and per-scene theme discovery (play / select / decide / result / course-result / grade-result). Scene elements have strict-typed normalizers (`image`, `imageset`, `value`, `float-value`, `text`, `slider`, `note`, `judge`, `gauge`, and the rest) with keyframe carry-forward, linear interpolation, `loop` wrap-around, and `divx` / `divy` cell math. `skin/default/` discovery wins ties against community themes that shadow it.
