# @be-music/player-skin-sdk

## 0.16.0

### Minor Changes

- 40b35b1: `resolveClearLampLight` flickers every lit clear lamp at full brightness, flashing towards white every `CLEAR_LAMP_FLICKER_MS` (100 ms), instead of dimming a FAILED lamp every 500 ms. The near-white HARD and MAX lamps take a deeper tint between flashes (ice blue, and more saturated hues) so their flicker shows too. The light also reports `flash`, so a skin can swell its glow on each flash. `CLEAR_LAMP_FLICKER_MS` replaces `FAILED_LAMP_BLINK_MS`.

### Patch Changes

- f7f3f18: `layoutTabularRun` gives a number's sign (`+`, `-`, `−` or `±` before a digit) the digit's cell width, so `+12`, `-12` and `±0` are equally wide and their digits line up. A hyphen between digits or letters, such as in a date, keeps its own width.
- Updated dependencies: `@be-music/player-engine@0.20.0`, `@be-music/player-scene-model@0.12.1`

## 0.15.0

### Minor Changes

- 57173c0: Add `BeMusicJudgmentState.targetDiff`, the EX score's difference from the score target's pace that a skin draws beside the judgment, with its `BeMusicTargetDiff` type and the `formatTargetDiff` helper that words it as `+12`, `-3` or `±0`.

### Patch Changes

- Updated dependencies: `@be-music/player-scene-model@0.12.0`

## 0.14.0

### Minor Changes

- e818eb2: Let result skins declare how long their entrance animation takes so video capture can include it.
- 5efb347: Add `gameplay.guideLabel` (`BeMusicGuideLabelStyle`): a skin can set the font, size and colours of the BPM GUIDE labels and lines the player draws over its lanes, including the new `#SCROLL` and `#SPEED` labels.
- 227d15a: Add `gameplay.laneCover` (`BeMusicLaneCoverStyle`): a skin that leaves the lane covers to the player can set their colour, the faint diagonal stripes on them and a line along their inner edge.
- e5aa821: Expose optional asset preparation progress to gameplay skin renderers while a chart loads.
- 6983838: Export the play options' values a skin's own option controls need: `DEFAULT_PLAY_OPTIONS`, `HISPEED_MIN`, `HISPEED_MAX`, `HISPEED_STEP`, `CLASSIC_HI_SPEED_STEPS` and `formatGaugeLabel`, so a skin can build them from the SDK alone.
- 756f27b: Expose an optional practice action so a select skin can ask the host to start practice for the focused chart.
- 0b1107d: Add `BeMusicSkin.narrowStage`, a gameplay canvas for landscape screens nearer 4:3 than 16:9 such as a tablet's, and the built-in `narrowCabinetStage`: the cabinet's lanes, HUD and 480 px height on a fluid stage 640 to 854 px wide. `resolveBeMusicStage` picks it in the standard layout below `NARROW_STAGE_MAX_ASPECT` (1.6) for charts that fit it (`supportsNarrowLayout`: every play mode but 24 / 48 KEY).
  
  `resolveCabinetLayout` and `resolveCabinetBGARect` follow the stage's width, dropping the score graph when the right-hand column gets too narrow. A stage's `doublePlaySideInset` puts double play's banks at its edges, as `twoPlayerSideInset` does for two players; on the narrow stage both are split, with the chart, the BGA and the judgement panel in the column between the banks. `isSplitPlayfield` tells a skin to draw such banks one by one.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/player-scene-model@0.11.0`, `@be-music/chart-model@0.13.0`

## 0.13.0

### Minor Changes

- 94b5e2d: `BeMusicGaugeType` is now the gauge pick: `gauge1P` and `gauge2P` can hold a gauge qualified with its source (`lr2:HARD`), which a skin may set and should label by the part after the colon.
- 0eba217: A practice play can now be told on the stage band. `BeMusicGameplayRuntime.practice` says the play is a PRACTICE run or one a seek made practice, and `resolveStageLabel(course, practice)` names a single chart `PRACTICE PLAY` instead of `FREE PLAY` then.
- 0d736c1: Add `describeBestRecord`, which turns a chart's best record into what a select card shows (lamp name, score rate and DJ Rank), and `resolveClearLampLight` with `CLEAR_LAMP_LABELS`, `CLEAR_LAMP_SHORT_LABELS` and `CLEAR_LAMP_COLORS`, which light a select bar's clear lamp (FAILED blinks, FULL COMBO and better cycle their hues).

### Patch Changes

- af62160: Default to BMS LNTYPE 1 when the chart omits the header, matching reference playback.
- 488ba86: Count an LRX chart's keys from its `lanetype`, as the engine does.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/player-scene-model@0.10.0`, `@be-music/shared-utils@0.8.0`

## 0.12.0

### Minor Changes

- a15f307: Add the judge detail, the judgment position, the course result card and the NONSTOP song info to the skin API.
  
  - Add `resolveResultCourseScroll` and `BeMusicResultFrame.shownMs`: a course card whose stages, laid out at their usual height, run past the card scrolls its stage list up (`offsetPx`), resting at the top and bottom, then fades out (`alpha`) and back in at the top to start over, by the time the result has been shown (`shownMs` goes on after the entrance, where `elapsedMs` turns `Infinity`).
  - Add `resolveResultCourseCard`, which gives a course run's result (an EXPERT, GRADE or NONSTOP run) as a skin's track column shows it: the course's kind and name, the stages reached out of the course's with the trophy earned, and every stage chart with its title, subtitle, artist, genre, level and difficulty, marked unplayed when the run never reached it. `COURSE_KIND_LABELS` (`DAN` / `COURSE` / `NONSTOP`) is exported too.
  - Expose the chart’s effective charatbeatHDX BGA placement mode to skins that draw their own BGA.
  - Hold effects can stay on the held long note: `BeMusicLaneFrame.holdTop` is the held note's top this frame, `holdSparks` takes a `maxRise` that keeps sparks under it (fading over the last `HOLD_SPARK_CEILING_FADE` pixels), and `clampHoldSparkX` keeps a spark inside the lane's width.
  - Add the judge detail to the gameplay runtime: `BeMusicJudgmentState.details` (the FAST / SLOW or ±ms text a skin draws with the judgment, from `formatJudgeDetail`) and `hidesJudgeCounts`, set when the player turned the judgment counts off.
  - Add `playfield.judgeOffsetY` to `BeMusicGameplayLayout` (how far the player moved the judgment and combo from the skin's own position, in stage pixels) and `resolveJudgeWordY`, which applies it and keeps the judgment inside the lanes. A Be-Music Skin places its judgment through it.
  - Add `BeMusicGameplayRuntime.songInfoFade` and `resolveSongInfoLayers`: while a NONSTOP play's song info crossfades into the next stage's, the runtime carries the song being replaced and the crossfade's progress, and `resolveSongInfoLayers(runtime)` returns the layers to draw, each with its opacity, so a skin crossfades its title block by drawing it once per layer.
  - Add `formatPacemakerLabel`: the score graph's pacemaker box leads a short name with PACEMAKER and lets a longer one (a score rate, a ranking place) stand alone, so it is not cut off.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-source@0.8.0`, `@be-music/player-engine@0.18.0`, `@be-music/player-scene-model@0.9.0`

## 0.11.1

### Patch Changes

- c967103: A chart whose only tails are FREE ZONE notes (channel `17` / `27`, as in BM98-era charts) no longer counts long notes in `resolveChartStats`, so the built-in skins stop tagging it `LN`.
- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-engine@0.17.0`, `@be-music/player-scene-model@0.8.1`

## 0.11.0

### Minor Changes

- 0f3c127: Mark an estimated difficulty, and tell a skin whether a chart has a README.
  
  - Mark an estimated difficulty: `resolveDifficultyName` returns `HYPER?` for one read from the chart's names and `HYPER??` for one from its note count, and the new `resolveDifficulty` returns the name with its `basis`. `DIFFICULTY_BASIS_MARKS` holds the marks.
  - The select frame tells a skin whether the chart under the cursor has a README: `BeMusicSelectFrame.hasReadme` for a canvas skin and `BeMusicDOMSelectFrame.hasReadme` for a DOM skin, so a README button can be enabled only then. The host shows the README in its own dialog, so `BeMusicDOMSelectFrame.readText` is removed. `BeMusicSelectActions.toggleReadme` is now declared as a property, like the other actions.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.16.0`, `@be-music/player-scene-model@0.8.0`

## 0.10.0

### Minor Changes

- b46629e: Result play tags and two-player figure boxes.
  
  - Adds `resolveResultPlayTag`, the tag a result screen shows beside its verdict: `AUTO PLAY` for a full AUTO play, `ASSIST` for a play whose replay used an assisted option by the assist policy the clear lamp and the Leaderboard follow, so neither reads as a plain play.
  - Fix the HI-SPEED label spilling out of its box in 5-key two-player play (a ghost on the second playfield): each side's gauge, score and hi-speed boxes now keep their 7-key size and position instead of shrinking with the narrower lane bank.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.1`, `@be-music/player-scene-model@0.7.0`

## 0.9.0

### Minor Changes

- f3900b2: Add shared note sizing and independent two-player layout support.

  - Export `NOTE_HEIGHT_LANE_RATIO` (0.21), `noteHeightForLane`, `resolveNoteHeight`, and `findWhiteLaneWidth` so skins can size every note from the playfield's white-key lane width.
  - Add `twoPlayer` layout input and output, stage `twoPlayerSideInset`, and an optional `twoPlayer` argument to `resolveBGARect` and lane geometry resolution. Keep independent players or replay ghosts on opposite sides of the monitor while double-play charts retain their shared field.
  - Extend cabinet layouts with second-player gauge, score, and hi-speed panels for skins that present independent players.
  - Expose optional folder ancestry in select frames, authored search text sizes, and video-monitor aspect fitting. Label charts without difficulty as `UNSPECIFIED`.
  - Expose chart beats, per-lane input brightness, directional scratch presentation, and replay ghost sides. Add shared helpers for four-beat scratch rotation and per-side AUTO PLAY / GHOST PLAY captions.
  - Align cabinet panels, extend lanes toward their keys, and vertically center gauge captions while reserving space for independent players and their gauges.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`, `@be-music/player-scene-model@0.6.1`

## 0.8.0

### Minor Changes

- a6ac50a: Skins can tell the long-note kinds and a hell charge note's state apart:
  
  - `BeMusicLongNote.backSpinScratch` marks a back-spin scratch, and new helpers draw the kinds by shape rather than colour: `resolveLongNoteMarks`, `isBackSpinScratchLongNote`, `hellChargeZigzag` (an HCN's zigzag centre line, as a polyline that can flow either way) and `backSpinChevron` (the chevron on a BSS's tail cap).
  - A released hell charge note no longer reads as dropped for good: `BeMusicLongNoteState` gains `'draining'`, the state of an HCN whose lane is up while it passes the judgement line (let go early or missed at the head), which goes back to `'held'` when the lane is pressed again.
  - `resolveHellChargeLook` gives a hell charge note's look by state (a violet HELL colour on standby, an orange glow while held, a dim red while draining), pairing each colour with a glow strength, a zigzag colour (`lineColor`) and a zigzag motion (`flow`: `1` down, `-1` back up, `0` still) for `hellChargeZigzag`.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`, `@be-music/player-scene-model@0.6.0`

## 0.7.0

### Minor Changes

- b4bba7c: New `BeMusicGameplayRuntime.targetPaceEXScore`: the pacemaker's EX score at this point of the play when the host knows it (a replay ghost). `resolveScorePace` takes it in place of the target held to the share of notes judged, so a score graph paces against where the ghost really stood.
- f985491: Add the cabinet play layout:
  
  - `cabinetStage`, `resolveCabinetBGARect` and `resolveCabinetLayout` place the keys, gauge, score, hi-speed, score graph, stage band, players, judgement panel, BPM and tempo around the standard lanes, and centre a double-play field on the stage with the chart and judgement panel in a left column.
  - A stage's playfield bounds take `doublePlayCenterX` to centre double-play lanes, and `resolveBGARect` receives the playfield's left edge.
  - `resolveScorePace` and `formatScoreDiff` drive a score graph against a pacemaker and the best record, `resolveStageLabel` names the stage, and `resolveDifficultyName` reads `#DIFFICULTY`.
  - The gameplay runtime gains `bestEXScore`, `targetEXScore`, `targetLabel`, `course`, `playerName`, `tempo` and `random1P`, and the DOM gameplay frame's layout gains `mode` and `lanes`.
- 64ccdf5: The select frame gains `danRanks`, the player's dan rank in each key mode (`BeMusicDanRank`), and `describeDanRanks` puts them on one line (`7K 七段 · 14K 初段`).

### Patch Changes

- 270e291: `DEFAULT_TEXT_FONT` is the system sans-serif, so a skin that names no face draws without web fonts; a skin that wants one names it and lists it in `fontLoads`.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-engine@0.13.0`, `@be-music/player-scene-model@0.5.0`

## 0.6.0

### Minor Changes

- c314b06: Expose titleImage as a chart-image kind and provide a title artwork URL on DOM decide frames.
- 4027720: Add `BeMusicLongNote.releasedElapsedMs`, the time since the player let go of a long note early and it was judged dropped, and `longNoteCentreLineAlpha` / `LONG_NOTE_CENTRE_LINE_FADE_MS` so skins can fade a long note's centre line out after the release.
- 6a37426: Expose the independent channel 0A overlay as the optional BGA frame layer2 image so custom skins can composite both overlays above the base.
- df58b33: Add optional per-plane `opacity` and ordered NONSTOP `stacks` to `BeMusicBGAFrame`, including each stack's crossfade alpha. Existing top-level layer fields remain available to skins that do not consume the new data.
- d61020f: Expose optional per-plane `BeMusicBGAFrame.origins` for authored sub-region placement on the 256×256 BGA canvas, including each NONSTOP stack.

### Patch Changes

- a69f267: Lay out generic bmson keyboards as equal-width normal keys on one continuous side, without scratch widths or a double-play gap.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`, `@be-music/player-scene-model@0.4.0`

## 0.5.0

### Minor Changes

- 04cb631: Allow `BeMusicSkin` to mount native DOM select, decide and result screens and a DOM gameplay screen alongside Canvas surfaces, with DOM frame, action and lifecycle contracts and validated screen factories. DOM gameplay frames carry the stage geometry (playfield bounds per input layout, and the BGA rect in `layout`) so native HUDs can avoid the lanes, and DOM skins get the shared gameplay HUD runtime, play options, course context and full immutable play state.
  A skin that sets `gameplay.drawsOnDOM` draws the playfield in its DOM gameplay screen: it receives every `BeMusicGameplayFrame` through the screen's `drawPlayfield(frame)` (`BeMusicDOMGameplayScreen`) and needs no Canvas surface for gameplay. Validation reports `drawsOnDOM` without a `dom.gameplay` screen.
  DOM gameplay screens can seek through `BeMusicDOMGameplayActions.seek(seconds)` and `BeMusicDOMGameplayFrame.seekable`.
- 745a0db: Rename the That-Which-Must-Not-Be-Named lane geometry constants and helper to use `____` in their exported names.
- 06c331a: A stage can be fluid: `BeMusicStage.resize(size)` lets a skin lay its stage out at the screen's aspect ratio instead of being letterboxed into it. `resolveBeMusicStage` resizes a fluid stage to the screen, keeping its 480 px short side, and the new `resolveFluidStageSize` and `resolveFluidStage` expose that sizing. Stages without `resize` keep their fixed size.
- aba15df: Add a two-player play's 2P player to the gameplay runtime and DOM frame (`runtime.secondPlayer`, `state2P`), the floating hi-speed flag, per-side LIFT and note opacity for CONSTANT, so skins can draw them.
- 603b23a: Expose optional `poorOverlays` on BGA frames so skins can render `#POORBGA 1` over the normal layers.
- 48f2fe2: `BeMusicDOMSelectFrame` carries `searchError`, why the chart filter expression searched for does not parse, for a DOM select screen to show.
- b80a4f9: Export the shared `clamp` helper so skins can reuse numeric bounds through the SDK without importing player internals or extra utility packages.

### Patch Changes

- 004651b: A RANDOM MIX bar reads `draw a course` with an `RND` badge in the select list, and a course folder's count leaves it out, as it does the NEW COURSE bar.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/player-scene-model@0.3.0`, `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- ad210fa: Use chart-based names for chart facts, images, and best records, including `ChartStats`, `BeMusicChartBestRecord`, `chartBestRecord`, and `courseBestRecord`. Rename judgment types and consume result data through `chart` and `replay`. Keep `BeMusicStage` unchanged; previous renamed API spellings are removed.
  
  Rename the package from `@be-music/skin-sdk` to `@be-music/player-skin-sdk` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-source@0.4.0`, `@be-music/player-engine@0.10.0`, `@be-music/player-scene-model@0.2.0`

## 0.3.0

### Minor Changes

- 8a051a5: Expose shared player-scene-model library entries, play options, play/results and course data to custom skins.
  
  - Support course bars and records, keyboard-wheel lanes, 24/48-key filters, additional sort modes, touch-scroll rows and in-place search state.
  - Provide chart facts from the resolved chart, shared clear-lamp/rank vocabulary and result presentation for single plays, course stages and complete runs.
  - Add deterministic hold-spark effects.
  - Validate required font-load declarations and report missing skin metadata instead of failing during loading.
  
  Migration: use chart entries (`entry.chart`, `folder.charts`) and the shared library types from `@be-music/player-scene-model`. Use canonical abbreviation spellings and shared result/record types. The developing skin API revision is `0`; existing revision-1 declarations remain accepted.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/player-engine@0.9.0`, `@be-music/player-scene-model@0.1.0`
## 0.2.0

### Minor Changes

- 7260b23: Skins now receive everything they need to match what LR2 and beatoraja skins can show. Every addition is optional or opt-in, so existing skins keep working unchanged.
  
  - Gameplay runtime: `song`, `lastJudgeDeltaMs` / `judgeTimings` (positive = late), `judgeWindows`, `laneCovers`, `visibleMs`, `greenNumber`, `minBpm` / `maxBpm` / `mainBpm`, `songLengthMs` / `songElapsedMs`, `failedAtMs` / `allNotesDoneAtMs` / `outroAtMs`, `gaugeRiseAtMs` / `gaugeMaxAtMs`, and `scoreHistory` / `gaugeHistory`.
  - Gameplay frame: `measureLines` and `bga` behind the new opt-in `drawsMeasureLines` / `drawsBga` flags, `drawsLaneCover`, per-lane press / release / hold times, long-note `mode` / `state`, `autoplay` on notes, and the `judge` behind each bomb.
  - Select frame: `playOptions` / `playOptionChoices` with `setPlayOption`, `cyclePlayOption`, and `toggleReadme` actions, `pointer`, `songRecord(song)`, and `hit` returning whether the pointer is over the rect. `BeMusicPlayOptions` and its value unions now live in the SDK.
  - Result data: `lamp`, `gaugeType`, `judgeRuleset`, `fast` / `slow`, and `judgeTimings`, with `binJudgeTimings` for timing histograms.
  - An optional decide screen (`skin.decide`), skin settings (`skin.settings`, resolved with `resolveBeMusicSkinSettings` and checked by `validateBeMusicSkin`), and `songImage(song, kind)` on every frame.
- 3f1b6b3: The gameplay runtime gains `songGenre`, and `bpm` is now documented as the BPM at the playhead.
- d2f7f82: Gameplay frames now carry mine notes: `frame.mines` lists each one as `{ kind, x, w, y }`, and a skin that sets `gameplay.drawsMines: true` draws them itself. Skins that leave it unset keep the player's built-in mine drawing, so existing skins still show mines.
- 9a79565: Add a portrait stage, so a skin can draw phones and tablets held upright on a 9:16 canvas instead of a 16:9 one shrunk into a thin band.
  
  - `BeMusicSkin.portraitStage` (optional): the canvas a skin draws on while the screen is taller than wide. `tallStage` is the built-in one, 480×854 (`wideStage` on its side), with its BGA in a 206 px square at the top left.
  - `resolveBeMusicStage(skin, screen, chart?)` picks the stage for a screen; gameplay keeps the landscape stage for charts too wide for portrait (double play, 24 / 48 KEY; see `supportsPortraitLayout`).
  - On a portrait stage `resolveGameplayLayout` lays the lanes across the stage's width in its lower part, in both the standard and the touch mode, keeps the BGA above them, and reports `orientation: 'portrait'` on the layout. `resolveGameplayLaneGeometry` takes the stage as an optional fifth argument.
  - `BeMusicSurface.orientation` and `BeMusicSelectSkin.portraitLayout` (optional), plus `resolveStageOrientation`, `resolveBeMusicSelectLayout`, `resolvePortraitLaneLayout`, `PORTRAIT_PLAYFIELD`, `TALL_STAGE_WIDTH`, `TALL_STAGE_HEIGHT`, `TALL_STAGE_BGA`, and the `BeMusicStageOrientation` type.
- 7f01985: Add a touch gameplay layout, so a host can give touch-screen players finger-sized lanes and skins receive them through the layout they already read.
  
  - `resolveGameplayLayout` takes an optional `layoutMode: 'standard' | 'touch'` (default `'standard'`, unchanged geometry). In `'touch'` the lanes spread from the stage's left margin to the judgement tally's column with every key one width (at most 72 px) and a scratch 1.4 keys wide, the lanes run from y 48 (below the header band) to a judgement line at y 330 (above the bottom HUD band), so no built-in HUD panel covers them, and `bga` is `undefined`. The 24 / 48 KEY modes keep the standard layout.
  - `BeMusicGameplayLayout` gains an optional `mode` reporting the layout the host resolved.
  - New helpers: `resolveGameplayLaneGeometry` (lane rects, bounds, and judgement line for either mode), `resolveTouchLaneLayout`, `supportsTouchLayout`, and the `TOUCH_PLAYFIELD` constants, plus the `GameplayLayoutMode` type.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.8.0`

## 0.1.0

### Minor Changes

- 872c26c: Add `@be-music/player-skin-sdk`, the package be-music skins for the browser player are written against. It imports no rendering framework: the player hands a skin a canvas and plain per-frame data, and the skin draws with whatever it brings (the Canvas 2D API, raw WebGL / WebGPU, PixiJS, three.js, …).
  
  - Skin contract: `BeMusicSkin` and its surface and frame types (gameplay, select, result), `defineBeMusicSkin`, `validateBeMusicSkin`, and `BE_MUSIC_SKIN_API_VERSION`. A skin declares its metadata (id, semantic version, author), the canvas context it wants, optional `setup` / `teardown` hooks for its own renderer, and one `draw` per screen.
  - Stage and layout: `wideStage` and its BGA placement, `resolveGameplayLayout`, `resolveLaneRuns`, the lane geometry the player lays lanes out with (That-Which-Must-Not-Be-Named lane widths, the double-play gap, keyboard modes), and `resolveBeMusicLaneKind`.
  - Play state and sound: judgement words, moments (count-in, combo milestones, the clear line, full combo, combo break), effect levels, the loading caption, and `audioDrive` / `bandLevel` over the `BeMusicAudioFrame` analysis.
  - Song and result facts: the song entry types, select-row facts, result lamp and track rows, plus tabular figure layout and motion helpers.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/player-engine@0.7.0`, `@be-music/chart-audio-renderer@0.2.4`
