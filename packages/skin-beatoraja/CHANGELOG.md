# @be-music/skin-beatoraja

## 0.10.2

### Patch Changes

- Updated dependencies: `@be-music/player-scene-model@0.15.0`, `@be-music/skin-lr2@0.9.2`

## 0.10.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.22.1`, `@be-music/player-scene-model@0.14.1`, `@be-music/skin-lr2@0.9.1`

## 0.10.0

### Minor Changes

- 0eaf5b9: Know bmz-player's session mode (1970) and difficulty table ids (texts 20400-20410 and op 20411), by number and by name, so a skin written for it shows how the play was started and the chart's levels in the tables. `BMZ_NUM`, `BMZ_TEXT` and `BMZ_OP` name them, `BMZFacts` takes `sessionMode` and `tableLevels`, and `/scene` exports `planBMZSessionMode`, which tells the mode from the way a play starts.
- c48b12e: Read the BP, the gauge and the lamp of a result from the play instead of working them out again. After a 9 KEY play on a gauge that runs to 120, the gauge number (107) read the percentage on the result, such as 95 after 114 during the play. `BeatorajaResultInput` takes `finalGauge`, `missCount` and `lamp` in place of `gauge`.

### Patch Changes

- e883379: Draw the gauges of every ruleset as the beatoraja gauge they are nearest to. LR2's P.ATTACK and G.ATTACK, plugout's EX EASY and EXHAZARD, and plugout's EASY, HAZARD and EX course gauges were drawn as the NORMAL gauge and lit its ops.
- d6e5472: The full-combo timer and the result's gauge read the full combo and the gauge percentage from `@be-music/player-engine/ruleset`, so they cannot differ from the other screens.
- Updated dependencies: `@be-music/player-engine@0.22.0`, `@be-music/player-scene-model@0.14.0`, `@be-music/shared-utils@0.10.0`, `@be-music/skin-lr2@0.9.0`

## 0.9.0

### Minor Changes

- 1f69a3a: Know the ids bmz-player adds to beatoraja's for the decide, play and result screens, so a skin written for it finds them by number and by name: the chart's text, the judgments of the scratch and the keys apart, the next BPM change, the grades around the score, the key mode, the hi-speed mode, the long-note policy, START and SELECT, and a course's stages. The main entry exports `BMZ_OP`, `BMZ_NUM`, `BMZ_TEXT`, `BMZ_TIMER`, `isBMZIndexId` and `isBMZNumberId`.
  
  Add the resolvers behind them to `/scene`: `resolveBMZNumber`, `resolveBMZIndex`, `resolveBMZText` and `resolveBMZOps` over `BMZFacts`, `planBMZBPMChanges` and `findBMZBPMChanges` for the BPM changes, and `resolveBMZSplitJudge` for the judge areas. No id of beatoraja's changes its meaning.
  
  Read bmz-player's conditions joined with `&&` in a `draw` and an `op`, such as `"number(19062) >= 10 && number(19062) < 100"`, in Lua skins too, as its bundled antique skin does to draw one form of its BPM change at a time.
- 781dd6d: Read and resolve beatoraja skins closer to beatoraja, checked against its source and the skins people use:
  
  - Answer far more of beatoraja's ids, from shared tables: the score against the best record and the target, the points to the next rank, a chart's note kinds and densities, a folder's charts and lamps, the play options, the clock, the volumes, and each number as a rate for a `graph` or a `slider`. An id a screen has no value for hides its number instead of showing 0.
  - Follow beatoraja 0.9.0: the level bars of the select screen fill at level 9 on 5 and 10 keys, 12 on 7 and 14, 50 on 9, and 10 on 24 and 48; the CONSTANT op (400) is lit on the decide and result screens too; and a result shows the average duration (372, 373), a course's over its stages (`beatorajaResultDurationMs`), which read 0.
  - Read level 0 (96 and 45-49) on the select screen for a chart without a readable `#PLAYLEVEL`, as beatoraja and the other screens do; the number was hidden. Folders and courses show none.
  - Show a course bar's title on the title texts, which were empty, and the chart's `#TOTAL` (number 368) on the decide screen, which read 0.
  - Accept an id by beatoraja's property name, and `value`, `timer`, `draw` and `act` as Lua functions, or as a Lua script written as a text, wherever beatoraja takes them. A Lua function may also stand inside an `op` list.
  - Take or drop the conditional parts of a JSON skin by the options picked wherever beatoraja reads them, `note`, `gauge`, `songlist` and `bga` included (`resolveBeatorajaSkinConditions`).
  - Give Lua skins the `main_state`, `timer_util` and `event_util` of beatoraja, LuaJ's `require` steps with `package.path`, `load`, `loadfile` and `coroutine`, the keyboard and the pointer, and a view of the theme's files through `io`, `os`, `dofile` and `java.io.File`. A script still reaches nothing outside its theme, and one that never ends is stopped instead of hanging the page (`BeatorajaLuaInstructions`). A host can keep the files the skins write from one screen to the next (`LoadBeatorajaSkinOptions.writtenFiles`).
  - Read the files the theme ships through `io.open` and `io.lines`. A skin that lists its parts in a text file, such as m_select's select screen, failed to load. A file reads back exactly the bytes the skin wrote, and `seek` and `read(n)` count bytes, as Lua does.
  - Run Lua as LuaJ does where a skin can tell: `pairs` goes through the array of a table in order (a skin that added its elements that way was drawn back to front), a whole number prints without a fraction (`"img_" .. 10 / 2` is `img_5`), a sum past 32 bits does not wrap around, a function that wants an integer truncates a fraction instead of failing, `table.sort` keeps LuaJ's order and takes any comparison function, `os.time` reads a date, and `math.pow`, `math.atan2` and `bit32` work. A backslash before a character that starts no escape (`"\("`) stands for the character itself; RESULT SIMPLE FM failed with "invalid escape sequence" and its result screen was not shown.
  - Load a JSON skin saved in Shift_JIS. One with a character such as 表, whose second byte is a backslash, was reported as invalid JSON and left out of the theme.
  - Run an element whose `timer` is negative on the scene's own clock instead of never drawing it. A skin that picks a timer with an expression such as `-1 + 144 * started` lost its score graph on the play screen.
  - Read every list and table a Lua skin returns: one with a gap, or with a name among its entries (`dst = { {...}, stretch = 1 }`), was dropped whole. A function's number may come in quotes, and a timer it starts before the scene is on.
  - Read `hiterrorvisualizer`, `timingdistributiongraph`, `gaugegraph`, `bpmgraph`, `judgegraph`, sliders and graphs with the defaults, colours and cells beatoraja gives them.
  - Offer beatoraja's own offsets on every play skin: "All offset(%)", "Notes offset", "Judge offset" and "Judge Detail offset".
  - Convert a value of another type as beatoraja does, so a number in quotes (`r = "10"`) and a number given for a text work.
  - Keep each entry of a `songlist` in its place, holes included, and export the rules of its bars (`resolveBeatorajaBarValue`, `resolveBeatorajaBarTextIndex`, `resolveBeatorajaBarLabels` and the rest).
  - Bundle the videos a `source[]` names, as the files they are (`BeatorajaSourceMovie`), instead of reporting them as missing.
  - Read beatoraja 0.9's custom numbers (`number[]`, `normalizeBeatorajaSkinCustomNumbers`) and its judge readouts for the keys and the scratch, and `include`, `clip_x` to `clip_h`, `offsetcenter`, a font's `type` and `fallback`, and a text's `overflow`.
  - Show what the player has done: the judgments, score, clears, fails and last play of the best record, the totals over every play, and the internet ranking and the rival of a chart. The highest EX score (72) reads twice a chart's notes, played or not.
  - Step the MODE filter in beatoraja's order (`BEATORAJA_KEYS_FILTER_CYCLE`), and tell the charts the library took in within the last 24 hours (`isBeatorajaBarNew`).
  - Tell the layout of a number's digits from its cells alone, counted row by row. A `value` or `floatvalue` whose digits span several rows, or share a row with another frame, showed the wrong pictures.
  - Keep a long note's hold timer on from its head to its end, and count the rhythm timer (140) from the last bar line, 1000 ms to a beat (`advanceBeatorajaRhythm`). They started again at the note's end and on every beat.
  - Keep the timer for a score past the target's (352) off in a play without a target. It started at the first judgment.
  - Give a play no score until its first judgment. It started on 100 % and rank AAA.
  - Count a judgment right on time, those of AUTO PLAY included, as early (410-419), and a missed note as late, the end of a charge note included.
  - Light the ops of a course stage on the decide screen (290, 280-283 and 289) and name the course's stages there (texts 150-159).
  - Give the gauge as many cells as meet the borders of the mode an option changed the play to (`resolveBeatorajaGaugeParts`).
  
  These exports change with it:
  
  - `BeatorajaJudgeStateTracker` replaces `BeatorajaJudgeStateGraph`, `createBeatorajaJudgeStateGraph`, `resolveBeatorajaJudgeStateMove`, `BeatorajaPlayJudgeGraphInput`, `resolveBeatorajaPlayJudgeGraph` and `resolveBeatorajaResultJudgeGraph`: it follows a play's judgments and gives both judge graphs (`judgegraph[].type` 1 and 2). Their bars (`beatorajaJudgeCountBars`, `beatorajaNoteBreakdownBars`, `beatorajaTimingHistogram`) are gone.
  - The polyline helpers (`resolveBeatorajaScorePolyline`, `resolveBeatorajaGaugePolyline`, `resolveBeatorajaResultPolyline`) are gone, since beatoraja has no graph that draws one.
  - `BeatorajaChartFacts` replaces `BeatorajaSelectChartFacts`, and `BeatorajaSongListSlot` replaces `BeatorajaSongListRowRect`.
  - `isBeatorajaComboJudge` is gone: a judge plate's combo timer starts on every judgment, as in beatoraja.
- 987b2c5: `resolveBeatorajaJudgeEffect` takes an optional `fullCombo`, the engine's own verdict, which decides when the full-combo timer (48 / 49) starts. On a chart with `#CONDITIONAL` blocks the combo cannot be compared with the note count.
- 43eeb45: Show the judgment and its timing on the judge plates as beatoraja does:
  
  - `resolveBeatorajaJudgeEffect` times an empty POOR (空POOR) by its press, so the plate's FAST / SLOW op follows it instead of staying on the judgment before. It shows the MISS image of a `judge[]` entry (the sixth) instead of the POOR one.
  - A PERFECT lights neither FAST nor SLOW, AUTO PLAY's included; it used to light the one of the press, or keep the one of the judgment before. An offset under 1 ms lights neither op either.
  - The timing numbers of the 2P plate (526) and POPN 9 KEY's third plate (527) are resolved beside 525, each from its plate's own latest judgment: `plateDeltasMs` replaces `lastJudgeDeltaMs` in `BeatorajaPlayNumberInput`, and a judge effect's `timing` carries the offset as `deltaMs`.
  - POPN 9 KEY's third plate shows the BAD, POOR and MISS images for its own judgments. They followed the first plate's, so a break on the third plate drew nothing or the wrong image. `judgeOpForKind` returns the new `BEATORAJA_OP.P3_JUDGE_BAD`, `P3_JUDGE_POOR` and `P3_JUDGE_MISS` for them.
- ae6d991: Recognize FOOTPEDAL play skins (type 19) and reserve them for pedal charts. Use 9KEYS, 14KEYS or 10KEYS skins when a dedicated skin is unavailable.
- e070a85: Read `len` and `ref` of an `image[]` as beatoraja does. A `len` above 1 splits the cells into that many groups, `ref` picks the group, and `timer` / `cycle` animate the cells inside it; `ref` used to pick a single cell, so a clear lamp with several cells a row showed another lamp. Without such a `len`, `ref` does nothing and every cell animates. `imageRefFrame` takes the elapsed time as a third argument for this.
  
  Add `imageListIndex`, beatoraja's rule for every image list: a value past the end picks image 0 instead of the last image, and a negative value picks none. `imageRefFrame` follows it, and returns `undefined` for a negative value or a `len` above the number of cells.
- 4edadee: Leave the mine hits that LR2 counts as POORs out of the notes judged and the combo breaks (number 425). They stay in the POOR and BP numbers.
  
  Take the play's own count of the notes judged (`BeatorajaScoreInput.judgedNotes`) for the numbers read from it. On 9 KEY a BAD leaves its note to be judged again, so the judgments do not add up to the notes.
- 98f1bf5: Give the per-lane judgment refs (500-519) beatoraja's values, so a two-image key beam lights on PERFECT alone and POPN 9 KEY's GREAT image shows for a GREAT only: 1 PERFECT, 2 / 3 GREAT, 4 / 5 GOOD and 6 / 7 BAD (FAST / SLOW), 8 while an LN is held, 10 / 11 an empty POOR and -1 on a lane the play's mode lacks. `beatorajaLaneJudgeValue`, `initialBeatorajaLaneJudgeValues` and `BEATORAJA_LANE_HOLD_VALUE` replace `beatorajaLaneJudgeImage` and `BEATORAJA_LANE_JUDGE_WINDOW_MS`: the value has no time limit.
- 0e8ead2: Add a reader for POMYU character files (`.chp`): `parsePomyuChara`, `compilePomyuChara`, `samplePomyuCharaSegment` and the `resolvePomyuChara*` helpers that bind motions to the play timers and pick the `pmchara[]` entries a chart's character replaces. The file is read as beatoraja's `PomyuCharaLoader` reads it.
- d102960: Show the finished run on a result skin, and compare it with the player's record from before the run, for a chart and a course, as beatoraja does:
  
  - Numbers 71, 75 and 76 (and 171, 174 and 177) read the run's EX score, max combo and BP, where beatoraja's default skin shows SCORE, MAX COMBO and MISS COUNT; they always showed 0. The BP counts BAD, POOR and empty POOR and the notes a run that ended early never judged, as beatoraja's does.
  - `BeatorajaResultInput.previousBest` takes the record (beatoraja's `getOldScore()`). Numbers 150 and 170 (its EX score), 173 (max combo), 176 (BP), 371 (clear lamp), 183 and 184 (score rate) and graphs 112 and 113 read it, and 152, 172, 175 and 178 the run's differences from it. Without a record its EX score is 0, and its max combo and BP and the differences from them draw nothing.
  - The ops light for a run that beat or equalled the record's EX score, max combo, BP and score rate (330-332 and 335, 1330-1332 and 1335), and for the record's rank (320-327). They never lit, so a skin could not announce a new record. A first play is compared with an empty record: it updates every part it scored on, and the record's rank is F.
  - The score numbers that need no record but read 0 are filled on a play and a result: the highest EX score (72), the distance to the next rank (154, `beatorajaNextRankDistance`), the rate again (155, 156), and the running EX score on 71 and 171 of a play.
  
  `resolveBeatorajaResultNumber` returns `undefined` for a number that draws nothing, `resolveBeatorajaOptionIndex` takes the record's lamp as `previousLamp` for an image on ref 371, and `BEATORAJA_OP` and `BEATORAJA_NUM` name these ids.

### Patch Changes

- 989ddb1: A skin's Lua functions take much less memory per call and run somewhat faster: the interpreter hands the registers of a finished call to the next one instead of making new ones.
  
  - `composeBeatorajaValueShift` and `composeBeatorajaFloatValueShift` take the cells already composed for the value as an optional last argument.
  - `combineBeatorajaOffsets`, `beatorajaOffsetShift` and `imageFrameRect` take an optional object to write into.
- 7a3f95f: beatoraja skins load faster. A Lua file of a skin is compiled once and run again from that, instead of being compiled for each screen of each song; the files of the skins used last stay compiled, up to a megabyte of source. Copying the header of a JSON skin, picking the default files of a skin and placing its judge words and combo numbers take less time. The destinations of a skin share one object shape, which the renderer reads faster each frame.
- 0b88b4a: Show the note count, BPM and duration a catalog gives for a chart (`LibraryChart.catalogStats`) on the select screen, and hide the ones it does not give.
- 1e04c94: Fix the hi-speed, lane cover, white and green numbers differing from beatoraja's:
  
  - The current white and green numbers (312 / 313) ignored `#SCROLL` and `#SPEED`. They divide by the scroll rate at the playhead, which the chart facts carry as `scrollRateAt`, and read 0 while `#SCROLL` is zero or negative. The green number 313 drops its fraction instead of rounding it, as beatoraja's integer division does.
  - With the floating hi-speed, the lane cover number (14) and 312 / 313 counted a LIFT that was switched off, so SUDDEN+ at 300 read 333.
  - The "lane cover on" ids among 1312-1327 subtract the lane cover the player set even while it is off, and the green ids are rounded once instead of twice, which put about one in eight off by one. As in beatoraja, 1312-1327 leave `#SCROLL` and `#SPEED` out.
  - 10, 311 and 312 are computed on 32-bit floats like beatoraja's, which corrects values that were off by one: a hi-speed of 1.05 reads 104 on number 10, as there.
  
  While `cover` slides to a new setting, 14, 314 and 1312-1327 read the setting itself, passed as the new optional `settledCover`.
- b8603fc: Read KaleidBeat's per-lane `potion` images in a beatoraja note set.
- 7f2d535: Fix the play time, the time left and the song progress at a tempo other than 1: they followed the chart's time instead of the time played, which beatoraja shows. `BeatorajaPlayClock.time` carries it. The song length stays the chart's own.
- ab02cc7: Light `OPTION_PLAYABLEBAR` (op 5) on a course whose missing stages the Be-Music Registry delivers, as it can start (`canStartCourse`).
- Updated dependencies: `@be-music/skin-lr2@0.8.0`, `@be-music/player-scene-model@0.13.0`, `@be-music/player-engine@0.21.0`, `@be-music/shared-utils@0.9.0`

## 0.8.4

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.20.0`, `@be-music/player-scene-model@0.12.1`, `@be-music/skin-lr2@0.7.8`

## 0.8.3

### Patch Changes

- Updated dependencies: `@be-music/player-scene-model@0.12.0`, `@be-music/skin-lr2@0.7.7`

## 0.8.2

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/player-scene-model@0.11.0`, `@be-music/skin-lr2@0.7.6`

## 0.8.1

### Patch Changes

- 4d66838: Load beatoraja JSON skins faster by deriving the header from the parsed skin.
  
  Index Lua files once during theme discovery and reuse module lookups across skins in the same directory.
- 09b16bf: A beatoraja Lua skin's `io.open` no longer returns a handle that accepts every write and reads back nothing. Files now live in memory for one skin evaluation: a file exists once the skin has written it and reads back what was written, and opening one it never wrote for reading fails as Lua specifies, so a skin's existence checks see the truth. Nothing is persisted.
- b0637d3: Animate signed number strips through their 24-cell frames.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/player-scene-model@0.10.0`, `@be-music/skin-lr2@0.7.5`, `@be-music/shared-utils@0.8.0`

## 0.8.0

### Minor Changes

- 5f343fc: Find a sound set's guide sounds, and fix the sign of the judge timing number.
  
  - Find a sound set's guide sounds (`guide-pg` to `guide-ms`, in `sound/` then `defaultsound/`) with `discoverBeatorajaSystemSoundPaths`.
  - A beatoraja skin's judge timing number (525) read with the wrong sign: it is now positive for an early press, as beatoraja's `getRecentJudgeTiming` is.
  - beatoraja skins draw the corrected LR2 HAZARD gauge as HAZARD.
  - The RANDOM slot of the `option1p` / `option2p` buttons steps the shared RANDOM, now one option for every source.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.18.0`, `@be-music/player-scene-model@0.9.0`, `@be-music/skin-lr2@0.7.4`

## 0.7.3

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.17.0`, `@be-music/player-scene-model@0.8.1`, `@be-music/skin-lr2@0.7.3`

## 0.7.2

### Patch Changes

- b1d7637: The decide screen lights the difficulty ops of the difficulty a chart's names, else its note count, suggest when it has no `#DIFFICULTY`.
- Updated dependencies: `@be-music/skin-lr2@0.7.2`, `@be-music/player-engine@0.16.0`, `@be-music/player-scene-model@0.8.0`

## 0.7.1

### Patch Changes

- 0e9771e: The result ops lit neither autoplay op. They now light `AUTOPLAY_ON` for a full AUTO play's result and `AUTOPLAY_OFF` otherwise, as beatoraja's `OPTION_AUTOPLAYON` reads the play mode on the result screen too.
- Updated dependencies: `@be-music/player-engine@0.15.1`, `@be-music/player-scene-model@0.7.0`, `@be-music/skin-lr2@0.7.1`

## 0.7.0

### Minor Changes

- c73abd8: Recognize JSON skins when a theme folder is opened directly without a `skin/` ancestor, while ignoring unrelated settings files. Match LuaJ module loading for missing, nil-returning, false-returning, and recursive modules, and execute `dofile` on every call with all of its return values so skin fallback logic and repeated layout scripts behave as authored.

  Correct LIFT and HIDDEN+ offsets in skin coordinates and supply the lane-cover offset so decorations and cover readouts move in the direction authored by the skin. Respect the LIFT enable switch when computing those offsets.

  Preserve parent positional offset IDs as `BeatorajaDestinationGroup.parentOffsets` when expanding relative judge combo numbers, so they follow the judge word during LIFT and judge-position changes.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`, `@be-music/skin-lr2@0.7.0`, `@be-music/player-scene-model@0.6.1`

## 0.6.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`, `@be-music/player-scene-model@0.6.0`, `@be-music/skin-lr2@0.6.1`

## 0.6.0

### Minor Changes

- 2f9c7ec: A play skin's judgment and combo display can now be hidden: every `judge[]` image and combo digit is gated on a new synthetic op, `BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN`, which `resolveBeatorajaJudgeDisplayOps` lights while the play runs LR2 SILENT automatic judge timing (LR2 shows no NOWJUDGE / NOWCOMBO there) and, with its new optional `chartHidesJudge` flag, for a chart's HIDJUDGE. `resolveBeatorajaJudgeEffect` takes an optional `{ bombs: false }` that leaves out the bomb timers for a chart's DARK2.
- 56a1709: `BeatorajaPlayNumberInput.targetEXScore` feeds numbers 121-123 (target score, its rate and the digits after the dot over the chart's notes), which read 0 without one.

### Patch Changes

- f2de2f7: LIGHT ASSIST EASY lights clear-lamp op 1101 and reads clear index 3, and ASSIST EASY lights op 1100 and reads index 2, as beatoraja's `ClearType` numbers them. Before, the ASSIST EASY gauge's clear lit op 1100.
- 0e7cb5f: The lane option buttons (42 / 43) step beatoraja's own RANDOM, S-RANDOM and CONVERGE and `optiondp` (54) its own BATTLE, and another source's value shows on the slot of its bare name (ADR 0019).
- Updated dependencies: `@be-music/player-engine@0.13.0`, `@be-music/player-scene-model@0.5.0`, `@be-music/skin-lr2@0.6.0`

## 0.5.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.12.0`, `@be-music/shared-utils@0.7.0`, `@be-music/player-scene-model@0.4.0`, `@be-music/skin-lr2@0.5.0`

## 0.5.0

### Minor Changes

- 0222566: Add HCN timer ID helpers and deterministic score, HCN, and POMYU character timer transitions so skins can animate rank thresholds, changing holds, character reactions, and music completion.
- 4b662ac: Carry optional emptyPoor counts in score inputs and judgedPoor in result facts. Show MISS and combined miss numbers separately from note POORs, avoiding double counting when an LR2 result folds empty POORs into its displayed count.
- 96379ce: Add resolveBeatorajaGaugeTypeOps and use it for play and result gauge-frame conditions. HARD and course survival gauges now select the hard frame, and the EX condition follows beatoraja’s gauge classes, including EASY and ASSIST-EASY.
- 406542d: Expose the skin's loading timing fields in typed headers and retain them during Lua header extraction so the browser can honor authored loading and READY intervals.
- 84ed176: Add resolveBeatorajaOptionIndex for shared LN mode, HS-FIX and clear-lamp image indices so image refs and Lua event_index display the same selected options and records.
- 2e36e77: Add `BEATORAJA_OP.CONSTANT` (400) and `resolveBeatorajaConstantOps`, which lights it while the player's Visual CONSTANT setting is on, as beatoraja's `BooleanPropertyFactory` does.
- ef7acdf: Discover the optional `playStop` system sound in dropped themes.
- e6ae625: Add `resolveBeatorajaOptionButton` and `resolveBeatorajaPlayOptionIndex`: the select screen's option buttons step the play options and their labels read them, as beatoraja does. The RANDOM 1P / 2P buttons (42 / 43) step through beatoraja 0.8.9's ten lane options in its order for the play mode passed in (`BeatorajaOptionButtonMode`: `Random.OPTION_GENERAL`, or `Random.OPTION_PMS` for PMS), and the automatic display-timing button (75) switches the automatic judge-timing mode between OFF and beatoraja's calibration, reading LR2's modes as off (#777).
  Report START BPM HS-FIX with beatoraja's original option index, show the judge display timing on number 12, and show the player's LN MODE on the LNMODE image where the chart leaves its long-note mode undefined.
- 9f91b58: Resolve beatoraja's replay slot ops (196-198, 1196-1208) on the select and result screens and the replay buttons (19, 316-318), and pick a theme's `resultclose` / `course_close` sounds instead of taking `resultclose.wav` as the generic result jingle.
- b577f31: New `resolveBeatorajaSeekTimers`: the timers a play skin changes when the play seeks — every running timer but the scene's stops, the rhythm timer starts again, and the full gauge and each side's end of the notes start once when the second sought is past them.

### Patch Changes

- 6b2c5f1: Stop the GAUGE_MAX timer when the gauge drops below its actual maximum and restart it on each return to full, so skin effects follow the current gauge instead of remaining active for the rest of the play.
- 712ac9e: Restore delayed Lua draw predicates such as WMII_FHD lasers and key flashes by exposing `os.clock()` in seconds from the host-provided scene clock.
- 56feee0: JSON skins load faster: `relaxBeatorajaJSON` copies the untouched runs between its edits as slices instead of rebuilding the text one character at a time, and returns well-formed JSON unchanged, about 2.3× faster on the bundled play skin.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/player-scene-model@0.3.0`, `@be-music/skin-lr2@0.4.0`, `@be-music/shared-utils@0.6.0`

## 0.4.0

### Minor Changes

- bae00ea: Use `BeatorajaChartTextInput`, `resolveBeatorajaChartText`, and chart fields for scene text inputs. Adopt canonical replay and judgment models while preserving beatoraja format keys and operation identifiers.
  
  Rename the package from `@be-music/beatoraja-skin` to `@be-music/skin-beatoraja` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/skin-lr2@0.3.0`, `@be-music/player-engine@0.10.0`, `@be-music/player-scene-model@0.2.0`, `@be-music/shared-utils@0.5.0`

## 0.3.0

### Minor Changes

- dfc7a17: Provide `@be-music/skin-beatoraja/scene` with deterministic resolvers for select, decide, play, result and course screens, including numbers, text, options, timers, graphs, offsets and system sounds.
  
  - Extend named skin IDs for course constraints, stages, random-course bars, folder statistics and note density.
  - Resolve skin fallback consistently across That-Which-Must-Not-Be-Named, PMS and keyboard modes, and expose the selected fallback variant.
  - Match beatoraja's rank, main BPM, lane-cover and LIFT values, including per-mille cover readouts.
  - Load Lua skins without unnecessary console output.
  
  Migration: use the canonical uppercase-abbreviation API names. Resolve clear lamps with `@be-music/player-engine/ruleset` and map them with `beatorajaClearLampOp`; `computeClearLampOp` is removed.

### Patch Changes

- Updated dependencies: `@be-music/skin-lr2@0.2.0`, `@be-music/player-engine@0.9.0`, `@be-music/player-scene-model@0.1.0`, `@be-music/shared-utils@0.4.0`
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

- Updated dependencies: `@be-music/shared-utils@0.3.0`

## 0.1.1

### Patch Changes

- 5b3f2f6: Cache a `BeatorajaPathIndex` per source map (WeakMap-keyed) that groups files by lowercased parent directory. `expandBeatorajaWildcard` used to walk every key in the source map and re-run `path.toLowerCase()` + `lastIndexOf('/')` per call — once per `source[]` entry in `bundleBeatorajaSources`. Now resolves in `O(filesInTargetDir)` via the precomputed directory bucket. `describeMissingWildcardDirectory` shares the same index instead of running two more full scans.
- Updated dependencies: `@be-music/shared-utils@0.2.1`

## 0.1.0

### Minor Changes

- 09f8a2b: Initial release: a renderer-independent parser and normalizer for beatoraja's JSON and Lua skin formats.

  Covers the 2-phase Lua evaluation contract (`skin_config = nil` → header → populated `main()`) on a Fengari sandbox, `if` / `values` flattening, `*` wildcard / `filepath[]` overrides, case-insensitive asset lookup, and per-scene theme discovery (play / select / decide / result / course-result / grade-result). Scene elements have strict-typed normalizers (`image`, `imageset`, `value`, `float-value`, `text`, `slider`, `note`, `judge`, `gauge`, and the rest) with keyframe carry-forward, linear interpolation, `loop` wrap-around, and `divx` / `divy` cell math. `skin/default/` discovery wins ties against community themes that shadow it.
