# @be-music/player-scene-model

## 0.12.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.20.0`

## 0.12.0

### Minor Changes

- 57173c0: Add the `judgeTargetDiff` play option (off by default, live during a play): the built-in skins show the EX score's difference from the score target beside the judgment, on its own apart from `judgeDetail`.

## 0.11.0

### Minor Changes

- 8bb3272: Expose optional library metadata so select skins can distinguish Bemuse server folders and difficulty-table folders from other folders.

### Patch Changes

- 6fc57e2: Fix the LIFT keys jumping to the kept height: raising a LIFT that is off now starts from the judgement line, where it shows, instead of from the 0.1 it keeps while off, and lowering it while off does nothing.
- 0c8bb34: Keep registered Bemuse server folders in the library while their charts load. Unavailable folders can be focused but cannot be opened.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`

## 0.10.0

### Minor Changes

- 94b5e2d: The `gauge1P` and `gauge2P` play options now take a source-qualified gauge pick (`lr2:HARD`, `beatoraja:EX-HARD`) besides a bare gauge type. `keepGaugePick` is the ruleset-change rule: a qualified pick stays, and a bare one the new ruleset lacks returns to GROOVE. `cyclePlayOptionValue` steps on from a qualified pick's gauge type, and `formatGaugeLabel` labels it by that type.
- 355fc10: Play options gain `crazyJudge` (nanasigroove's GOOD2BAD / GREAT2BAD), `crazyHellJudge` (HELLJUDGE) and `crazyAddMine` (ADDMINE), kept apart from the other sources' options because none plays as they do. `crazyAddMine` replaces the mine option while it is on, which stays beatoraja's (`PlayerMineModifier`).
- 5002b99: Add the `crazyNotes` play option (`CrazyNotesOption`: OFF, DOUBLE, COPY or DBLCOPY) for nanasigroove's NOTES conversion.
- 87ae513: The lane option type `RandomMode` gains `RANDOM+`, nanasigroove's RANDOM+, which only a chart's `774:RANDOM_RANDOM+` selects; it is never offered to the player.
- 5b16c66: Add the `practiceCarriedLongNotes` play option (on by default), passed to the engine as `PracticeSelection.carriedLongNotes`: a PRACTICE play keeps a long note held into its bars from before them.
- 56e435f: `PlayOptions.practiceGauge` takes a source-qualified PRACTICE gauge (`beatoraja:ASSIST-EASY`), which `resolvePracticeSelection` passes on with beatoraja's GAUGE CATEGORY for a beatoraja gauge and `keepPracticeGauge` keeps across a ruleset change. `practiceGaugeSource` names the source a pick plays on.
- d088f5f: Add the `practiceRestBefore` and `practiceRestAfter` play options (0 to 8 bars, 1 by default) and pass them on as `PracticeSelection.restBarsBefore` and `restBarsAfter`.
- 1d57a1a: `PlayOptions` gains `windowHold`, beatoraja's WINDOW HOLD (default off).

### Patch Changes

- 7436dd8: The result lamp of a play on another source's gauge than the judge ruleset's own follows that source, so a clear on LR2's DEATH under beatoraja judging is no longer read as an EX-HARD clear.
- b5e9970: Add validated per-side play settings for the LR2 scratch-inclusive lane options.
- 488ba86: Read an LRX chart's play variant from its `lanetype`, as the engine does.
- ac6a5be: Speed up the gauge and PRACTICE option helpers (`formatGaugeLabel`, `keepPracticeGauge`, `cyclePlayOptionValue`, `resolvePracticeSelection`): a bare gauge pick no longer goes through the source-qualified split, and the PRACTICE selection is built without spreads.
- 0da5638: `playResultFromCourseRun` shows a plugout course run's result with plugout's 100,000-point score, as a plugout stage's result does.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.9.0

### Minor Changes

- a15f307: Add the play options for the LR2 mania options, the AC and beatoraja display options, score targets and GUIDE SE.
  
  - Add the play options `laneBrightness` (0–100, 100 by default) and `judgeDisplay` (`SKIN` or `OFF`) for AC 34's lane brightness and judgment display.
  - Add the `autoScratchNotes` play option (`SHOW` by default, or `HIDE`) for AC 34's auto scratch note display.
  - Add the play options `showJudgeArea` and `markProcessedNotes` (both off by default) for beatoraja's judge area display and mark processed note.
  - `CourseStageView` carries each stage chart's artist and genre, so a result screen can name the charts a course run played.
  - `scrollCourseStages` gives a course run's result as its stage list shows at a time into the screen, scrolling a course with more stages than a skin's rows up one stage per step and starting over once the last stage is on the bottom row.
  - Add the `guideSE` play option and the six guide sound slots (`guidePG` to `guideMS`, `GUIDE_SOUND_SLOTS`), which a beatoraja sound set fills by path.
  - Add the `judgeDetail` (`OFF`, `FAST_SLOW`, `MS`), `judgeDetailSplit` and `judgeCounts` play options, listed among the live display options.
  - Add the `judgePosition` play option (a whole percentage of the lanes' height within ±`JUDGE_POSITION_LIMIT`, clamped by `clampJudgePosition`) and list it among the live display options.
  - Add `pickLiveDisplayPlayOptions` and `LIVE_DISPLAY_PLAY_OPTION_KEYS`: the display-only play options a running play follows at once.
  - Add the `lr2Gambol` play option (0 = OFF, 1, 2) for LR2's mania option GAMBOL.
  - Add the play options `lr2AddNotes`, `lr2Loudness`, `lr2AddLongNotes` and `lr2AddMines` (0 = off, 10–100) for LR2's mania chart generators.
  - Add the play options for LR2's mania drawing options (`lr2Acceleration`, `lr2Earthquake`, `lr2Tornado`, `lr2SuperLoop`, `lr2Char`, `lr2Heartbeat`, `lr2Nabeatsu`, `lr2SinCurve`, `lr2Wave`, `lr2SpiralEffect`, `lr2SideJump`), all off by default.
  - Add the lane options `S-RANDOM-CORRECTED` and `CONVERGE-CORRECTED`, offered next to the faithful LR2 ones: LR2's nine-key S-RANDOM without the tenth destination LR2's draw reaches, and LR2's CONVERGE without that destination and with its 2P target on the key picked.
  - Add `SOFTLANDING-1` and `SOFTLANDING-2` to the `scrollModifier` choices.
  - The lane options offer RANDOM once instead of once per source, and S-RANDOM as LR2's (which AC shares) and beatoraja's; the LR2 RANDOM button cycle steps the shared RANDOM. Settings and replays holding `lr2:RANDOM`, `beatoraja:RANDOM`, `____:RANDOM` or `____:S-RANDOM` still validate and read as RANDOM and `lr2:S-RANDOM`.
  - Add `chartSeconds` (the chart's length the histories' progress runs over) and `gaugeGraphType` (the gauge the graph shows when it was stepped off the played one) to `PlayResult`.
  - Add the ranking targets (`IR_NEXT_*`, `IR_RANK_*`, `IR_RANKRATE_*`, in beatoraja's default list) and `SCORE_RATE` to `SCORE_TARGET_IDS`, with the `scoreTargetRate` play option, `parseRankingScoreTarget`, `resolveRankingTargetIndex` and `clampScoreTargetRate`. `resolveScoreTarget` takes the rate and the ranking's score.
  - Add `resolveScoreTarget` and `SCORE_TARGET_IDS` (beatoraja's rank-border, MAX and NEXT RANK targets), and the `scoreTarget` play option, `RATE_AAA` by default.
  - Offer the battle choice `SP-TO-DP-CORRECTED`, LR2's SP TO DP without DP FLIP on a DP-TO-SP merge.
  - `formatGaugeLabel` names the new `DEATH-CORRECTED` gauge pick DEATH corrected.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-source@0.8.0`, `@be-music/player-engine@0.18.0`

## 0.8.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-engine@0.17.0`

## 0.8.0

### Minor Changes

- 0f3c127: Take the PRACTICE range from the bars picked, and list charts under an estimated difficulty.
  
  - PRACTICE's range now comes from the bars picked on the chart's score rather than from the play options: `PlayOptions` no longer has `practiceStartMs` / `practiceEndMs`, and `resolvePracticeSelection(options, ruleset, range?)` takes the range (`PracticeRange`, chart milliseconds) as its own argument, the whole chart without one. The range picker helpers (`resolvePracticeRangeChart`, `binPracticeNoteDensity`, `practiceTimeToX`, `practiceXToTime`, `findPracticeMeasureAt`, `resolveShownPracticeRange`, `pickPracticeRangeHandle`, `dragPracticeRangeHandle`) are removed; `formatPracticeTime` stays.
  - Add `resolveLibraryChartDifficulty` and `resolveLibraryChartDifficultyValue`: a library chart's own `#DIFFICULTY`, else the one estimated from its names, else from its note count, with its `basis`. The difficulty filter and course views now use it, so a chart without `#DIFFICULTY` is listed under the estimated difficulty, as beatoraja does.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.16.0`

## 0.7.0

### Minor Changes

- ba20133: An AUTO play's result was indistinguishable from a manual play's. `PlayResult` now carries `autoPlay` for a full AUTO play (a course run takes it from its stages' replays), and the new `isAutoPlayResult` reads it, falling back to the recorded replay's mode.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.1`

## 0.6.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`

## 0.6.0

### Minor Changes

- 0c69ffb: Add the PRACTICE range picker's helpers (#948): `resolvePracticeRangeChart` reads a resolved chart's measure starts, length and judged note times, and `binPracticeNoteDensity`, `practiceTimeToX` / `practiceXToTime`, `findPracticeMeasureAt`, `resolveShownPracticeRange`, `pickPracticeRangeHandle`, `dragPracticeRangeHandle` (snapping to measure starts while keeping a range of at least `PRACTICE_MIN_RANGE_MS`, END 0 = to the end) and `formatPracticeTime` (`m:ss.s`) draw and drag the range.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`

## 0.5.0

### Minor Changes

- 19e3099: The new `applyChartLaneCovers` returns the lane covers to draw under a chart's M-SUDDEN and LINEMOVE. M-SUDDEN shows the player's SUDDEN+ cover at its own height, and LINEMOVE adds to the LIFT up to `CHART_LINE_LIFT_MAX`. The player's covers themselves are left unchanged.
- abb0a9d: PRACTICE options work under every judge ruleset (#933): `practiceGauge` accepts every ruleset's PRACTICE gauges, and the new `resolvePracticeSelection` and `keepPracticeGauge` turn the stored options into the PRACTICE a play under a ruleset runs (its own gauge, GAUGE CATEGORY under beatoraja only, JUDGERANK and TOTAL except under AC).
- caec15a: The lane options offer RANDOM, S-RANDOM and CONVERGE once per source under every judge ruleset (`lr2:RANDOM`, `beatoraja:RANDOM`, `____:RANDOM`, ...), with the ruleset's own first, and BATTLE as `beatoraja:BATTLE` and `____:BATTLE` (ADR 0019). `RANDOM_CYCLE` holds LR2's six own lane options (OFF, MIRROR, `lr2:RANDOM`, `lr2:S-RANDOM`, SCATTER, `lr2:CONVERGE`), so an LR2 skin's RANDOM button draws each on its own cell. The new `isRandomModeChoice` accepts these and the bare names older settings hold, which `resolvePlayOptionValue` and `resolvePlayOptions` keep as the ruleset's own.

### Patch Changes

- 232d977: A single play's result lamp now follows the judge ruleset's assist rule. An assisted clear shows LIGHT ASSIST EASY or ASSIST EASY under beatoraja rules, at most EASY under LR2's and ASSIST EASY under That-Which-Must-Not-Be-Named's. Before, it showed the gauge's lamp.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-engine@0.13.0`

## 0.4.0

### Minor Changes

- a69f267: Preserve declared generic bmson play variants and key counts in the library even when only a few keys contain notes.
- 9a70860: Add compulsory chart hi-speed state that bypasses user limits and temporarily overrides user, course and replay speed controls. Preserve the underlying user view for exact restoration and separate replay recording.
- 817e848: Expose the bmson zero-total policy in shared play options, with validated choices and a beatoraja-compatible default.
- b955178: Offer AUTO and COUPLE battle selections while retaining OFF as the compatibility default.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.3.0

### Minor Changes

- 3b3312a: Accept final full-combo eligibility in score inputs and preserve broken combos when finishing a play, keeping result lamps and combo displays consistent after empty POOR.
- 48f2fe2: A search that starts with `?` is a chart filter expression, the SQL `WHERE` clause beatoraja random courses use: the list shows the charts it selects (from every folder at the root), in its own `ORDER BY` order when it has one. Charts are read through the new `Library.chartFilterRecord`, else `libraryChartFilterRecord`. An expression that does not parse filters nothing, and `browseSearchError` says why. New `parseBrowseSearch`, `browseSearchError`, `libraryChartFilterRecord` and `filterEntriesByChartQuery`.
- b3f593e: Add the `playStop` system sound slot and map LR2 `STOP` and beatoraja theme paths to it.
- 095fbd2: Add `PlayResult.fromReplay` (and a `fromReplay` option of `playResultFromPlayState` and `playResultFromCourseRun`), so a skin can mark the result of a replay played back, a course replay's stage and course results included.
- 9995058: Add the play options and choices of the judgment, hi-speed and view options, the lane arrangements, the chart modifiers, the gauge options, the battle and conversion modes, CUSTOM JUDGE and PRACTICE, among them:
  
  - START BPM hi-speed anchoring, keeping LR2's button order.
  - The source-defined OFF, ON, SUDDEN-only and HIDDEN/LIFT-only display-area visibility choices.
  - OFF, AC LEGACY NOTE and beatoraja LN REMOVE.
  - EX-HARD through the shared option validation, keeping LR2's gauge cycling.
  - `judgeTimingAutoAdjust`, the automatic judge timing mode (`'OFF'`, `'BEATORAJA'`, `'LR2-ON'`, `'LR2-SILENT'`, default `'OFF'`) (#777).
  - `bpmChangeWarning` (off by default) for AC 34's BPM-change warning.
  
  SUDDEN+ is kept as a fraction of the lane above the LIFT, with a LIFT per side switched on and off on its own, and the floating hi-speed's covers as fractions of the whole lane. `resolveConstantVisibility` decides Visual CONSTANT and takes `noSpeed`, which turns it off for a course with the `NO_SPEED` constraint, as beatoraja's `LaneRenderer` does. A two-player play has a 2P result (`PlayResult.secondPlayer`).
  `resolveRandomModes` offers the lane options only one source defines under every ruleset: R-RANDOM, SPIRAL, H-RANDOM, ALL-SCR, RANDOM-EX, S-RANDOM-EX and the PMS arrangements (beatoraja), and SCATTER (LR2), while CONVERGE stays with LR2 and beatoraja. Its second argument marks the 1P side of a chart copied onto both sides, which adds SYNCHRONIZE RANDOM and SYMMETRY RANDOM, and `isDuplicatedBattleChoice` tells those battle modes apart (#774).
- 575e4b5: `LibraryCourse.randomMix` marks LR2's RANDOM MIX bar, and `resolveLR2RandomMixKeyMode` gives the key mode a RANDOM MIX draws under a key filter (7 under ALL, as LR2 does).
- 54698f1: Add the replay slot model (`REPLAY_SLOT_COUNT`, `ReplaySlotState`, `firstReplaySlot`, `stepReplaySlot`) and the `resultClose` / `courseClose` system sound slots, which `resolveResultJingles` returns as the result's `close` sound.
- cf6ed23: `reducePlayState` takes a `seek` event with the engine's `PlaySeekSnapshot`: the play state becomes the one the engine rebuilt at the second sought (graphs, timings, early / late counts, gauge, EX score, combo and max combo), so a play that seeks reads as one that judged the same notes live, and a frame's own `combo`, `maxCombo` and course combo win over what the judgments counted. `ReplayViewCursor.seek(timeUs)` returns the recorded view at a seek target, even within the previous change interval, so hosts can reapply it.
  Play results carry a `practice` flag and omit replay data when they are practice, and live course-stage outcomes are carried apart from replays so a practice course builds its result without a course replay.

### Patch Changes

- 745a0db: Resolve course results using the `____` identifier for the That-Which-Must-Not-Be-Named ruleset.
- 0f333de: LR2 full combos now show a cleared result even below the gauge border, keeping the result verdict consistent with its FULL COMBO lamp.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.2.0

### Minor Changes

- ad210fa: Use `PlayResult.chart` and `PlayResult.replay` for result data, and `JudgmentKind` / `JudgmentTiming` for judgment types. Rename the current-view snapshot helper to `captureReplayView` to distinguish capture from replay-view resolution. Previous names are removed.
  
  Rename the package from `@be-music/scene-model` to `@be-music/player-scene-model` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-source@0.4.0`, `@be-music/player-engine@0.10.0`

## 0.1.0

### Minor Changes

- 8a051a5: Provide runtime-neutral, deterministic models shared by built-in, LR2 and beatoraja scene implementations.
  
  - Model chart/folder/course libraries, immutable browsing state, search, sorting, filters, favourites, cursor restoration and play options.
  - Model play state, gauges, scores, timed judgments, hi-speed, lane covers, display values and recorded play views.
  - Model results, course views, course combos, verdicts and system sounds for single plays and course runs.
  
  Use chart-based library vocabulary and canonical abbreviation spellings, including `BGAMode`, `HSFix` and `referenceBPM`.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/player-engine@0.9.0`
