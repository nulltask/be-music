# @be-music/skin-lr2

## 0.9.2

### Patch Changes

- Updated dependencies: `@be-music/player-scene-model@0.15.0`

## 0.9.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.22.1`, `@be-music/player-scene-model@0.14.1`

## 0.9.0

### Minor Changes

- 8e7960f: Fix the judge rank an LR2 skin shows for a bmson chart: a `judge_rank` of 100 (NORMAL) showed as EASY. `resolveLR2JudgeRankOp` takes the `metadata.rank` of a chart, with its unit, instead of a number.

### Patch Changes

- e883379: Show the gauges of every ruleset as the LR2 gauge they are nearest to. A result played on beatoraja's HAZARD or plugout's EXHAZARD lit the ops of the normal gauge instead of the red one, and plugout's EX gauges had no cell on the gauge button.
- c48b12e: Show the BP (177) that the play's record keeps: a full combo of a chart with `#CONDITIONAL` blocks counted the notes of the branches not taken as missed. The result of a practice no longer shows the player's best lamp, EX score, max combo and BP as bettered by it, since a practice is not saved.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-source@0.11.0`, `@be-music/player-engine@0.22.0`, `@be-music/player-scene-model@0.14.0`, `@be-music/shared-utils@0.10.0`

## 0.8.0

### Minor Changes

- 1080dff: LR2 themes load faster and hold far less memory, above all a theme packed in `.dxa` archives, such as LITONE4: its files are unpacked when a scene reads them, not all of them up front.
  
  `openDxaArchive` lists the files of an archive as `DxaArchivedFile`s without unpacking them, and `openDxaArchivesAsFlatFiles` replaces `extractDxaArchivesAsFlatFiles`. An entry of `LR2Skin.files` can be such a file, which `readLR2FileBytes` reads. A damaged archive does not stall the load or stop it with an error.
  
  Less work is repeated for every kind of theme:
  
  - DDS and 32-bit TGA sheets decode several times as fast.
  - The type in the `#INFORMATION` row of each `.lr2skin` is read once per theme, instead of once for every skin the loader looks for.
  - The play skins of one theme share the search for the files of a `#CUSTOMFILE`, and an image path with a `*` in its file name looks through its own folder instead of every file of the theme.
  - The CSV files of a skin are split into rows faster, and a `.lr2font` is read without the megabytes of temporary strings that delayed the start of a song.
- 6b762dd: Read and resolve LR2 skins closer to LR2 and OpenLR2, checked against the skins people use:
  
  - Read a skin for the state its scene starts in: `readLR2SkinForState` evaluates the `#IF` rows on the ops that hold at that moment, and `loadedLR2Skin` returns the skin as it was loaded.
  - Go by the innermost `#IF` alone, as LR2 does. Skins set one `#IF` after another without an `#ENDIF`, and every block after the first one that did not hold was dropped: a result screen stayed black with the BGA size on EXTEND, and a rank's background was missing.
  - Answer the same ids on every screen. The decide, play and result states resolve the best record, the charts of the folder, the target, the options, their buttons and the course, and the id tables name every op, number, timer, slider, button and bar graph (`LR2_BARGRAPH`) LR2 has, with OpenLR2's own (FAST / SLOW, LIFT, lane arrangements).
  - Recognize a skin written for beatoraja (`LR2Skin.dialect`) and read beatoraja's columns in it: negated conditions, digit padding and spacing, gauge parts and `#SRC_GROOVEGAUGE_EX`, judgments for up to three places and the states of a `#SRC_BUTTON`. Its graphs of the notes, the BPM and the timings (`#SRC_NOTECHART`, `#SRC_BPMCHART`, `#SRC_TIMING_1P`, `#SRC_TIMINGCHART_1P`) are in `LR2Skin.beatorajaCharts`.
  - Drop draw conditions on the elements LR2 never checks them for, where a stray value hid judgments, gauges, lines or graphs.
  - Take the default file of a `#CUSTOMFILE`, else the first in name order, and pick the canvas by the size the full-screen destinations cover, so 640×480 skins with far slide-ins keep their size.
  - Keep the canvas a skin was loaded with in every state a scene reads it for. The size OpenLR2 reads from an `#INFORMATION` row counts too, and one declared in a file the skin includes does not, as in OpenLR2 and beatoraja: Colorbleed's select screen was drawn at a third of its size.
  - Place each level, lamp, rank and rival image of a bar at its own destination (`#DST_BAR_LEVEL`, `#DST_BAR_LAMP` and the rest by index), as LR2 does. In `LR2BarLayout`, `LR2BarLevelPart`, `LR2BarLampPart`, `LR2BarRankPart` and `LR2BarRivalPart` carry it and replace `LR2BarLevelSource`, `LR2BarLampSource`, `LR2BarRankSource`, `LR2BarRivalSource` and `LR2BarRivalLampSet`.
  - Read `#BAR_AVAILABLE,from,to` as the range of bars a click moves the focus to. `LR2BarLayout.available` is `{ from, to }`, or `undefined` without the command, instead of a number.
  - Swap every part of a skin with a `#FLIPSIDE` in its own file, not in one it includes, and read `#SCRATCHSIDE`, `#NOBGA`, `#SCENETIME` and `#CUSTOMFOLDER`.
  - Tell the lane an auto scratch plays on the 2P side too (`isLR2AutoLane`), for its `#SRC_AUTO_*` notes.
  - Leave a theme without a play skin without one. A theme of a decide skin alone was played on that skin, with nothing but notes on the screen.
  - Read a skin with the `#CUSTOMOPTION`, `#CUSTOMFILE` and `#CUSTOMOFFSET` values a player picked (`readLR2SkinWithConfig`, `LR2SkinConfig`), and draw RANDOM afresh each time a scene reads the skin.
  - Show what the player has done and set: the judgments, score, clears and fails of the best record, the totals over every play, the options a chart was cleared with, the volumes (57-59) and the replay save rule (text 81).
  - Show the internet ranking and the rival of a chart, with the rival's lamp beside the player's on the bars.
  - Answer more buttons (13, 14, 19, 76, 77, 83, 90, 200-209 and 331), and say where the pointer holds a slider and what it sets there (`resolveLR2SliderGrip`, `resolveLR2SliderChange`, `resolveLR2ListSlider`).
  - Read `#HELPFILE` (`readLR2HelpFile`) and the bar titles for new charts (`isLR2NewChart`).
  - Read the rest of beatoraja's commands on a skin written for it: the lane covers and LIFT, image sets, number ranges, missed and growing notes, PMS characters, bar labels, trophies and graphs, and its built-in offsets and Judge Detail option.
- ae6d991: Recognize FOOTPEDAL play skins (type 19) and reserve them for pedal charts. Use 9KEYS, 14KEYS or 10KEYS skins when a dedicated skin is unavailable.
- 57c0366: Read KaleidBeat's note images in LR2 skin CSVs: `#SRC_CN_*`, `#SRC_HCN_*` and `#SRC_HLN_*` long-note parts, the long-note body images by state (`#SRC_LN_BODY_ACTIVE`, `#SRC_HCN_REACTIVE`, `#SRC_HCN_DAMAGE` and the rest) and `#SRC_POTION`. `listLR2LongNoteSourceKinds` lists the images a long-note part tries, in KaleidBeat's fallback order.
- 6640194: `loadLR2ThemeSkinsFromFiles` takes `onReadError`, called for each theme file that cannot be read. Such a file was skipped in silence.

### Patch Changes

- 0b88b4a: Show the note count and BPM a catalog gives for a chart (`LibraryChart.catalogStats`) on the select screen, and leave the numbers it does not give unset.
- e178779: Light LR2's BGA, long note and BPM change ops (170-173, 176 and 177) on the select screen for objects in the `#DEFAULT` branch of a KaleidBeat `#CONDITIONAL` block, and let a `#RANK` in it decide the judge rank ops (180-183).
- b46ae26: Show a chart's declared display BPM in the selection screen's start, minimum and maximum BPM numbers.
- 071bc57: Read BATTLE by its new option value `dx:BATTLE`, which follows the ruleset's new name, DX Mode.
- 84efc59: Show half-width katakana and the IBM extension characters, such as 髙, 﨑 and ⅰ to ⅹ, in LR2 bitmap fonts (`.lr2font`). They were left blank in titles, artists and other text: the codes of the katakana were not looked up, and the extension characters were looked up under NEC's second set of codes, which Windows, and so the fonts, do not use.
- 4edadee: Leave the mine hits out of the notes judged and the combo breaks (numbers 216 and 218, the running score rate and the ranks). Under LR2 they count in the POORs, and each lowered the rate as a missed note does.
  
  Read the notes judged from the play's own count on 9 KEY under beatoraja's rules, where a BAD leaves its note to be judged again and the judgments do not add up to the notes.
- 7f2d535: Fix the play time, the time remaining and the song progress (numbers 161 to 164, slider 6 and bar graph 1) at a tempo other than 1: they followed the chart's time instead of the time played, which LR2 shows. `LR2PlayFrame.time` carries it, in place of `LR2PlayView.totalSeconds`.
- ab02cc7: Light `PLAYABLE_BAR` (op 5) on a course whose missing stages the Be-Music Registry delivers, as it can start (`canStartCourse`).
- 66a47c9: Resolve the select, decide, play and result states faster: the ops of the chart, the player's facts and the options are added to one set instead of a list for each group, and a play frame copies the ops of its setup as a set.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-source@0.10.0`, `@be-music/player-scene-model@0.13.0`, `@be-music/player-engine@0.21.0`, `@be-music/shared-utils@0.9.0`

## 0.7.8

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.20.0`, `@be-music/player-scene-model@0.12.1`

## 0.7.7

### Patch Changes

- Updated dependencies: `@be-music/player-scene-model@0.12.0`

## 0.7.6

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/player-scene-model@0.11.0`, `@be-music/chart-model@0.13.0`

## 0.7.5

### Patch Changes

- 6587aa7: An LR2 skin now shows a source-qualified gauge pick (`beatoraja:EX-HARD`) by its gauge type: the option text, the gauge button's cell and the red-gauge ops read it as the bare gauge instead of showing the raw value on the first cell.
- 7bd8135: Pick the play skin of an LRX chart from its `lanetype`, as the engine does.
- 1b15a39: Speed up `resolveLR2GaugeTypeOps`: it returns shared read-only op pairs and checks a bare gauge pick without splitting it.
- b0637d3: Give the LR2 result screen's bar graphs and progress slider their native IDs: graphs no longer show an unrelated statistic under a native type, a BATTLE play fills the 2P graphs (14, 30-37), and the best-record and target graphs (12, 13, 15) stay undrawn while the result carries no score history.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/player-scene-model@0.10.0`, `@be-music/shared-utils@0.8.0`

## 0.7.4

### Patch Changes

- 5f343fc: Show the corrected HAZARD gauge and SP TO DP corrected on LR2 skins.
  
  - LR2 skins draw the corrected HAZARD gauge pick on the HAZARD cell and as a red gauge.
  - LR2 skins show SP TO DP corrected as SP TO DP (DP-TO-SP, 9-TO-7) and light the same battle and key-mode ops for it.
- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-source@0.8.0`, `@be-music/player-engine@0.18.0`, `@be-music/player-scene-model@0.9.0`

## 0.7.3

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-engine@0.17.0`, `@be-music/player-scene-model@0.8.1`

## 0.7.2

### Patch Changes

- b1d7637: A chart without `#DIFFICULTY` lights the difficulty ops, bar level kind, difficulty text and folder level numbers of the difficulty its names, else its note count, suggest instead of the undefined ones.
- Updated dependencies: `@be-music/player-engine@0.16.0`, `@be-music/player-scene-model@0.8.0`

## 0.7.1

### Patch Changes

- 0e9771e: The result screen kept AUTOPLAY OFF (op 32) lit after an AUTO play. It now lights AUTOPLAY (op 33) for a full AUTO play's result, as the play screen does, so a skin's AUTO PLAY indicator shows there too.
- Updated dependencies: `@be-music/player-engine@0.15.1`, `@be-music/player-scene-model@0.7.0`

## 0.7.0

### Minor Changes

- c73abd8: Parse the LR2 `#SCENETIME` directive into `LR2SkinTiming.sceneTime` so hosts can preserve the authored scene duration, including zero-duration transitions.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`, `@be-music/player-scene-model@0.6.1`

## 0.6.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`, `@be-music/player-scene-model@0.6.0`

## 0.6.0

### Minor Changes

- b8b0842: Add LR2's course IR flag to the select state: text 183 reads the selected course's flag (`ON` / `OFF`, `OFF` on any other bar) and button 253 draws cell 1 once the course is flagged. New `LR2_BUTTON.COURSE_IR`, `LR2_TEXT.COURSE_IR`, `resolveLR2CourseIRText` and `resolveLR2CourseIRButtonState`, and `resolveLR2CourseMakerAction` maps button 253 to `{ kind: 'ir' }`.
- efb8bd3: `LR2PlayFrame.target` (an `LR2PlayTarget`: the target's EX score now and over the chart) feeds number 151 (TARGET_SCORE), number 153 (the EX score less it) and bar graphs 14 / 15 (the target now and final over the chart's highest EX score). Without a target they read as before.
- 0e7cb5f: LR2's RANDOM buttons (42 / 43) step only through LR2's own six lane options: `@be-music/skin-lr2/state` adds `stepLR2LaneOption`, which moves to the next of OFF, MIRROR, RANDOM, S-RANDOM, SCATTER and CONVERGE, stepping on from another source's RANDOM, S-RANDOM or CONVERGE by its name and moving any other value to OFF (ADR 0019). The buttons draw SCATTER and CONVERGE on cells 4 and 5, and the buttons and labels read a source-qualified value by its bare name, so `beatoraja:S-RANDOM` draws the S-RANDOM cell and label and another source's one-player BATTLE reads as BATTLE.

### Patch Changes

- f2de2f7: The new LIGHT ASSIST EASY lamp reads as LR2's EASY bar lamp, as ASSIST EASY does.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-engine@0.13.0`, `@be-music/player-scene-model@0.5.0`

## 0.5.0

### Minor Changes

- 5486973: Select the proper play skin for opt-in PLAYER header modes and label explicit COUPLE selections.

### Patch Changes

- 7296a08: Borrow a single-player theme frame for generic bmson keyboards while their note columns use the host fallback geometry. Keep unknown key counts from producing an invalid key-mode operation.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`, `@be-music/player-scene-model@0.4.0`

## 0.4.0

### Minor Changes

- c423759: Add optional per-side judgments to LR2 play frames and expose the judgment display conditions used by colored lasers. Preserve the first destination row's controls so later zeroes do not restart intro animations, and prefer the matching SP/DP layout when a key mode is unavailable.
- feac622: Support resource-slot inheritance for IMAGE/LR2FONT CONTINUE and indexed HD/FHD resolution declarations. Correct the 14KEY/9KEY skin type mapping, honor the selected skin’s key-mode conditions, and resolve standalone theme assets by their longest matching directory suffix so same-named Play and Result textures or fonts are not confused.
- ef7acdf: Expose the stage-failure sound through `systemSounds.playStop`, resolving sound-set `#STOP` paths with the stock `playstop` fallback.
- 1623721: LR2's judge timing on the select panel: button 74 (`LR2_BUTTON.JUDGE_TIMING`) steps it by 1 ms within ±99 (`stepLR2JudgeTiming`, `LR2_JUDGE_TIMING_LIMIT_MS`), button 75 (`LR2_BUTTON.JUDGE_AUTO_ADJUST`) cycles OFF, ON and SILENT (`LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE`) and draws that cell, text 80 labels the setting instead of always reading OFF, and number 12 shows the judge timing on the select screen and, from the frame's `judgeTimingMs`, during play instead of 0 (#777).
- e8ebac6: Render an externally selected EX-HARD gauge with the red survival presentation and a valid original sprite cell.
  
  Use the original EASY sprite cell and normal gauge presentation for externally selected ASSIST EASY.
  
  Show LR2 BATTLE on LR2 skins: the select screen's BATTLE button and label, the 2P player's numbers, ranks, gauge ranges and groove gauge, the battle and EXTRA MODE ops, key-mode ops that follow the source chart, and the BATTLE play skins (`#INFORMATION` types 12 and 13).
- c179476: Support LR2's RANDOM MIX select buttons 260-266 and texts 190-196: `resolveLR2CourseMakerAction` maps the buttons to a `random-mix` action, `resolveLR2RandomMixButtonState` draws them at the value they edit, and `resolveLR2RandomMixText` / `formatLR2RandomMixSetting` write the settings as LR2 does (`OFF`, `NO LIMIT`, `LEVEL n`, `+- nBPM`, `n BPM`, `RANDOM`, `n STAGE`). A RANDOM MIX bar draws bar body 9, falling back to the course body.
- c5fc794: Light REPLAY PLAYING (op 84) instead of REPLAY OFF (op 82) on the play screen of a replay (`LR2PlaySetup.replay`) and on the result of one (`PlayResult.fromReplay`), as LR2 keeps its replay status on through the results.
- e4664f4: `resolveLR2PlayTimers` takes a `seek` moment: it stops the timers the judgments and the lanes started (gauge rise and full gauge, judgements, full combo, the bomb, long-note hold, key-on and key-off banks) and keeps the scene's, running the full-gauge timer again when the gauge is full at the second sought, so a play screen sought to another second no longer shows the judge plates, bombs and lane beams of the old position.

### Patch Changes

- 7e0797c: Use the renamed That-Which-Must-Not-Be-Named rank helpers when resolving play and result skin state.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/player-scene-model@0.3.0`, `@be-music/shared-utils@0.6.0`

## 0.3.0

### Minor Changes

- bae00ea: Rename the play-skin chart description to `LR2PlaySkinChart` and consume canonical chart, replay, and judgment models. Keep LR2 format identifiers and skin operation values unchanged.
  
  Rename the package from `@be-music/lr2-skin` to `@be-music/skin-lr2` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-source@0.4.0`, `@be-music/player-engine@0.10.0`, `@be-music/player-scene-model@0.2.0`, `@be-music/shared-utils@0.5.0`

## 0.2.0

### Minor Changes

- dfc7a17: Provide `@be-music/skin-lr2/ids` and `@be-music/skin-lr2/state` for named LR2 skin vocabulary and deterministic scene-state resolution.
  
  - Resolve screen options, numbers, text, sliders, graphs, buttons and timers from shared select, decide, play, result and course models.
  - Load course-screen definitions and theme system sounds.
  - Select keyboard-mode skin fallbacks using bmson's mode hint, including charts that use only a subset of keyboard lanes.
  
  Migration: use canonical names such as `LR2Skin` and `LR2BGAElement`. LR2 CSV commands retain their specification spellings.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/player-engine@0.9.0`, `@be-music/player-scene-model@0.1.0`, `@be-music/shared-utils@0.4.0`
## 0.1.6

### Patch Changes

- b20fc95: Pick a play skin for 24-key charts instead of returning nothing.
  
  LR2 never shipped a keyboard-mode skin, so `pickLr2PlaySkin` now maps the `'24'` / `'48'` chart variants onto the SP / DP That-Which-Must-Not-Be-Named fallback chains (`play_7` first for 24 keys, `play_14` first for 48). The mounted skin supplies the frame, gauge, and judge graphics while the 24 lanes themselves render through the host's fallback playfield.
- Updated dependencies: `@be-music/chart-model@0.4.0`

## 0.1.5

### Patch Changes

- Emit declaration-compatible types for the public `LR2_PLAY_VARIANTS` and path-table constants so consumers building under `isolatedDeclarations` no longer fail on the inferred `as const satisfies ...` types.

## 0.1.4

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.2.2`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.1.3

### Patch Changes

- 5b3f2f6: `autoDetectCanvasFromObservedCoordinates` now uses a two-stage rule when picking a design canvas for `#RESOLUTION`-less themes:

  1. **High inclusion (≥ 90 %)** — the candidate covers nearly all DST corners, so it's the design canvas. Handles cleanly-authored skins.
  2. **Plateau** — the candidate already contains a non-trivial fraction (> 30 %) AND the next bigger tier adds little (< 10 % of total corners). The remaining uncaught corners are far-off slide-animation keyframes the next tier doesn't catch either, so the current tier is the right design canvas.

  Fixes the LR2 default `decide.lr2skin` regression where slide-out keyframes flying elements off the right side dragged the detected canvas up to 1920×1080 and shrunk the on-screen chrome into the top-left quadrant.

- 5b3f2f6: Cache a `BasenameIndex` per source map (WeakMap-keyed) bucketed by lowercase basename, with parent / grandparent path slices precomputed so `resolveLr2IncludePath` / `resolveLr2AssetBytes`'s suffix-match comparisons don't re-lower on every call. The LR2 default theme ships hundreds of files; the previous `[...sourceFiles.keys()].find(...)` pattern dominated theme load + every per-frame `#CUSTOMFILE` resolve.
- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-source@0.2.1`, `@be-music/chart-model@0.3.1`

## 0.1.2

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`

## 0.1.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial renderer-independent LR2 skin parser package.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.1.0`, `@be-music/shared-utils@0.1.0`
