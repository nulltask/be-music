# @be-music/player-engine

## 0.20.0

### Minor Changes

- b61f1a9: Add the live play's lane arrangement to `@be-music/player-engine/lanes`: `arrangeChartLanes` applies DP FLIP, the BATTLE arrangements, each side's lane option, a chart's ALL / ALL+ shuffle and M-RAN to a prepared chart and returns the seeds it drew from, and `applyRandomMode`, `applyBattleRandomMode`, `pairTwoPlayerTwins`, `flipDPChannel` and `collectLR2SortObjects` expose its steps. They draw only from the seeds and the random the caller passes, so any host arranges a chart as the web player does.
- e64cb68: `ReplayRecordPolicy.leaderboard` is renamed to `ReplayRecordPolicy.scoreboard`, following the Leaderboard's rename to the Scoreboard; its values (`'main'`, `'assisted'`, `'unranked'`) are unchanged.

### Patch Changes

- 9815d9e: A live course run that went on past a stage given up with ESC under LR2's course gauge ended with a clear lamp instead of FAILED. The course result now sums live stage results, which are labelled `be-music/native`, under the stage replays' judge ruleset, so LR2's rule that such a course is FAILED applies.

## 0.19.1

### Patch Changes

- fae1c2d: Finish a reversed stage automatically when the reversing update exhausts LR2's internal event queue or passes the song deadline. Record that completion for replay playback.
- 1b03794: Mirror judging and drawing from the update that activates negative BPM, record it for replay, and wait for stage exit after reversal.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`

## 0.19.0

### Minor Changes

- 3358b76: A course stage given up with ESC now follows the course gauge's source, as the stage failure rule does: LR2's course gauges go on to the next stage while the gauge is at 2 % or more and the stage judged a GOOD or better, as `LR2body.exe` does, and the course lamp is FAILED in the end; beatoraja's class gauges (and the `____` courses that run on them) and plugout end the run, as before. Before, every gauge ended the run, which LR2 does not.
  
  - `courseGoesOnAfterGivingUp` (from `@be-music/player-engine/course`) states the rule.
  - `CourseRun.giveUp` returns `'next'` or `'finished'`, and `CourseRun.goesOnAfterGivingUp` asks before recording; an endless run always ends on a stage given up.
  - `simulateCourseReplay` stops at a stage given up where the target's course gauge ends the run, and `rejudgeCourseReplay` marks a run that ended on one `truncated` under a ruleset whose course gauge goes on.
  - A course on LR2's course gauge under another judge ruleset is FAILED when a stage in it was given up, as it is under LR2's own.
- 7436dd8: A gauge pick can now name its source (`lr2:HARD`, `beatoraja:EX-HARD`, `____:ASSIST-EASY`) and keeps it under every judge ruleset: that source's gauge table and TOTAL reading, auto-shift ladder, fallback gauge, course gauges and clear lamp. `PlayerOptions.gauge`, replays (`play.gauge`, `play.gauge2P`) and re-judging accept it, a result names the source in `gauge.source`, and `splitGaugePick`, `isGaugePick`, `gaugePickType`, `resolveGaugePickSource` and `qualifyGaugePick` are exported. A bare gauge still means the judge ruleset's own.
- 13d999a: Add `givenUpCourseStageShowsResult` to `@be-music/player-engine/course`: whether a course stage given up with ESC shows its result as FAILED before the run goes on or ends. LR2 shows it once the stage judged a GOOD or better; a gauge of another source shows none.
- 212d164: LRX chain notes play as plugout plays them: in a judged play, each press that sounds a note (an empty press included) plays the chain notes tied to it, each as long after the press as it follows the note in the chart, and without a press they stay silent. Before, they played in the background at their own times; AUTO play still does that. A replay sought past a press starts its chain notes partway, as it does the press's keysound.
- 46796b5: A NONSTOP course of LRX stages stitches into an LRX chart that keeps each note's sound values, chain notes and hidden notes, with its long notes as CNs. A course that mixes LRX with BMS or bmson, or LRX stages of different lane types, is refused (`lrx-mixed`, `lrx-layout-mismatch`).
- 2831f33: Replays and ruleset chart facts record an LRX chart's format as `lrx` instead of `bms` (`chart.sourceFormat`). Its rank and TOTAL still read as a BMS chart's. Readers before this change reject such a replay.
- f45d61a: Add `parseN2XCourseFile`, which reads a Nanasi Groove 2 chart list (`.n2x`, the `bmslist` Toy Musical 3 ships beside its charts) as an EXPERT course of its charts in order, without the unlock conditions. Its stages name their charts by the new `CourseStageRef.path` until a host binds them to the charts' hashes, and the course's source is `{ format: 'n2x' }`.
- c81cc53: Export `arrangeChartPlayLanes`, the engine's arrangement of a chart's nanasigroove `774:RANDOM_*`, so a host plays a chart's ALL / ALL+ with the same shuffle under every judge ruleset instead of through an LR2 or beatoraja lane option.
- 355fc10: nanasigroove's GOOD2BAD and GREAT2BAD keep every judgment and move the gauge as a BAD instead of collapsing the judge windows, HELLJUDGE narrows each window by nanasigroove's own ratio (PGREAT and GREAT 3/8, GOOD 1/3, BAD 1/4) instead of halving it, and ADDMINE places nanasigroove's mines through the new `NANASI_ADD` mine option. `PlayerOptions.playerChartPlayOptions` lets a player select GOOD2BAD / GREAT2BAD and HELLJUDGE. Replays recorded before this keep their earlier readings.
- 5002b99: NOTES DOUBLE, COPY and DBLCOPY now convert the chart as nanasigroove does: DOUBLE copies whole lanes into others in nanasigroove's order and keeps one object per instant on each lane, COPY leaves the mines on 1P, and DBLCOPY copies before it doubles both sides. DOUBLE runs on 5, 7, 9, 10 and 14 KEY and is diagnosed as unsupported elsewhere. A version 1 or 2 chart gameplay program keeps the earlier mirror-lane reading, so existing replays play as recorded.
- cce5da4: A play of the player's own nanasigroove NOTES COPY or DBLCOPY that copied the chart is now classified `no-save` (source `be-music`, `nanasi-notes:COPY` / `nanasi-notes:DBLCOPY`), since a record is of the chart's own key mode; a chart's own COPY and the player's DOUBLE, GOOD2BAD / GREAT2BAD and HELLJUDGE are unchanged. The replay records the player's options apart from the chart's in `play.playerChartPlayOptions`, which must match `chart.chartPlayOptions`, and `PlannedPlay` takes them so the planned record policy names the COPY as conditional.
- 7accbed: Adds the `plugout` judge ruleset (revision `plugout/0`), plugout4 -ARCADE EDITION-'s rules read from its executable: fixed windows by rank, charge long notes whose end is a release (a key held 200 ms past the end and an early release are BADs, a scratch held to the end is a PGREAT), the NORMAL / EASY / HARD / HAZARD gauges and their EX variants, course gauges with grade lives, a score out of 100,000 and lamps up to PERFECT. It is in `RULESET_IDS`, replays and re-judging accept it, and the new gauge picks `EX-GROOVE`, `EX-EASY` and `EX-DEATH` reach the EX gauges.
  
  It also follows these plugout rules:
  
  - A single play keeps going when a survival gauge empties, as plugout plays the chart to its end.
  - After a BAD the same press judges the lane's next note when that note lies less than 3 ms after the press.
  - AUTO SCRATCH only sounds its notes, which are neither judged nor counted.
  - An LRX chain note that starts its lane is judged but left out of the note count; replays mark such notes `uncounted`.
  - A press with nothing to judge plays plugout's lane sound cursor: the last note a press judged, the lane's next note after a long note is let go, or a hidden note that played since, starting from the lane's first note.
- 0da5638: Export `resolvePlugoutScore` from `@be-music/player-engine/ruleset`, so a host can show plugout's 100,000-point score for a summed course result.
- 56e435f: PRACTICE can now play on another source's gauge under any judge ruleset. `PlayPractice.gauge` takes a source-qualified pick such as `beatoraja:ASSIST-EASY` under LR2 rules, which plays on that source's PRACTICE gauge and TOTAL reading with the judge ruleset's windows, as a qualified gauge pick does (ADR 0019). `splitPracticeGaugePick`, `isPracticeGaugePick` and `qualifyPracticeGaugePick` are exported.
- 5b16c66: A looping PRACTICE play no longer drops the first beat of its bars: the seek back to the loop's start rebuilt the judge up to the time it overshot the end, so the notes on the range's first beat counted as already passed, and AUTO skipped them too. `applySeek` takes a `judgeFromSeconds` that the judge and the realtime audio go to, while the clock goes on from the time sought.
  
  A loop of picked bars is now seamless with rest bars after them too (`isSeamlessPracticeLoop`): it goes back the moment it reaches its end and draws the next round's notes through the rest, instead of waiting for the last judgments and dropping the next round's notes onto the lanes.
  
  `PlayPractice.carriedLongNotes` keeps a long note that starts before the range and ends in it, and starts the play early enough to play it from its head.
- d088f5f: A PRACTICE play can now rest more or fewer bars around its range. `PlayPractice.restBarsBefore` and `restBarsAfter` (each absent is 1, as before; 0 starts and ends at the range itself) set how many whole bars `resolvePracticePlayWindow` adds before the first bar picked and after the last.
- 05993ae: A PRACTICE play's first notes no longer start on the judgement line, and a loop with no rest after the bars no longer jumps. The first round starts a bar before the range even with `restBarsBefore` 0 (`PreparedPlaybackChartData.practiceLoopStartSeconds` is where each loop goes back to). With `restBarsAfter` 0 a looping play goes back the moment it reaches the range's end, carrying the time past it, and `renderNotes` draws the next round's notes past the end, so the loop runs on without a seam.
- 130f80c: Export `resolveChartPlayProgram` from `@be-music/player-engine/replay` so players and replay verifiers can share the rules for resolving effective chart options and identifying which options the player contributed.
- 33536f3: Replays can record each input source's device name, off by default. `InputSource.deviceName` carries the name a host reported (a browser's `Gamepad.id`), and the recorder keeps it in `play.inputSources` only under the new `ReplayRecordingOptions.includeDeviceNames`, with control characters removed and cut to 128 characters. `createInputSourceTable` takes `{ deviceNames: true }` to keep names, and `parseReplay` validates `deviceName` when present. The name is not part of a source's identity and judging never reads it.
- 0269d96: Add `AudioSession.scheduleEventAt(event, outputSeconds)`: a session whose write head (`scheduledSeconds`) runs ahead of its output now gets each realtime sound the engine queues (background sounds, `#xxx97` / `#xxx98` volume changes, AUTO play's keysounds) with its due time on the output clock, so it can start it exactly then instead of on the tick that queued it. Sessions without it are unchanged: those sounds still go through `triggerEvent`.
- e588b01: `fetchTableHeaderCourses` now returns the header's `data_url` as `dataURL`, resolved against the header URL, so a host can look up where to download a course's stages in the table's song list.

### Patch Changes

- fd3315f: Under the `____` ruleset a bare `DEATH` or `DEATH-CORRECTED` gauge outside a course is now refused with a `RangeError`, as every other bare gauge a ruleset lacks is (LR2's EX-HARD, the attack gauges outside LR2). It used to play silently as EX-HARD, while re-judging refused it and the Options dialog returned it to GROOVE. Re-judging now reports such a replay as `not-simulated` (`gauge`) under its own ruleset too, instead of failing inside the simulation. Other rulesets that accept the gauge use the old EX-HARD curve to recover the failure time. A course stage still plays `DEATH` on the class gauge, and another source's pick (`lr2:DEATH`) keeps its source's gauge.
- 110dea8: Under the `____` ruleset a charge-note release inside the GOOD window is now a PGREAT, as community documentation of the game says GREAT and GOOD releases are upgraded to PGREAT; before, the borrowed beatoraja tail windows gave a GREAT or GOOD. The GOOD and BAD bounds and the empty-POOR window stay provisional, borrowed from beatoraja.
- 203885f: Mines under AC judgment now follow LR2's mine policy instead of a provisional rule of their own: a key-down detonates a mine only ahead of the judge line, inside the GREAT window, a held key detonates it at the crossing, and each hit counts one POOR without breaking the combo. AC has no mines, so this is a Be-Music extension; replays re-judge under the imported policy.
- 71e61f9: Speed up practice gauge validation, judgment window calculation, course stage setup, and replay simulation.
- 232aebe: A host that aborts `holdAfterChart` before the chart is over now ends the play as soon as nothing is left to judge, instead of running on to the chart's end, so a play finished by ESC after its last judgment reaches its result without waiting out the remaining background sounds.
- be797a5: NONSTOP carries a stage's `#EXWAVxx` `r` rate and drops an `#EXWAVxx` a later `#WAVxx` of the slot redefined.
- cf287e6: beatoraja's gauges now run in single precision, as Java `float` does: the table, its TOTAL, LIMIT_INCREMENT and MODIFY_DAMAGE scaling, each delta and each sum round to float32, so a gauge near a border clears or fails as in beatoraja. LR2's per-note GROOVE and EASY gain is divided in float32 (`total / (float)notes`) while HP stays double.
- 94b5e2d: LR2's GRADE-course reset of the EASY and G.ATTACK gauges accepts a source-qualified gauge pick: it reads the gauge type and keeps the source, so `beatoraja:EASY` plays the course on `beatoraja:GROOVE`.
- b67cfb3: Under LR2 judgment, `#DEFEXRANK` and `#EXRANKxx` now scale the `#RANK 2` windows by their percentage, the base value the command's definition names: `#DEFEXRANK 120` is ±21.6 / ±48 / ±120 ms, where it was ±19.8 / ±52 / ±112 ms by interpolation between LR2's NORMAL and EASY ranks. bmson `judge_rank` and PRACTICE's JUDGERANK keep the interpolation. Replays re-judge with the new windows.
- b5e9970: Support scratch destinations in LR2 S-RANDOM, SCATTER and CONVERGE while preserving their note placement and record rules.
- 7011db4: An LRX chart's play ends where plugout ends it: at its end-of-song note, else 3 s after its last sound note.
- e5dce2a: Count a sample with its own rate or release correctly in the debug estimate of the voices playing.
- 346b21a: Lay out Nanasi Groove 2 `.n2s` charts as PMS: a 9 KEY chart named `.n2s` takes the PMS lane layout, and a NONSTOP stage from an `.n2s` file stitches as a `.pms` stage.
- 87ae513: A chart's nanasigroove `774:RANDOM_RANDOM+` is recorded in the replay as its own lane value `RANDOM+` instead of beatoraja's `RANDOM-EX`, so a replay no longer reads as if the player chose beatoraja's option. The shuffle is unchanged, and replays recorded before keep `RANDOM-EX`.
- d334392: A stitched NONSTOP chart now carries its first stage's `#STAGEFILE`, `#BANNER` (through `assetPath`), `#PLAYLEVEL` and `#DIFFICULTY`, as it does `#BACKBMP`, so the decide and play screens show the stage file and banner the NONSTOP entry stands for; before, they showed none. The map gives each stage's as `map.stages[].stageFile`, `banner`, `playLevel` and `difficulty`.
- 7167234: Speed up replay re-judging and ruleset resolution, which had become several times slower:
  
  - `resolveRulesetConfig` counts a replay's notes in one pass and resolves a lane mode's scratch lanes once, instead of looking them up through the play-mode table on every call.
  - Gauge picks are split by one table lookup, and bare picks skip the split.
  - beatoraja's float32 gauge tables and class gauge rows are built without per-call closures and copies.
  - `applyChartPlayOptions`, `createInputSourceTable`, `resolveCourseStageStartGauge` and the course and record lamp helpers build their results without spreading optional fields or deleting absent keys.
- d921e63: Reuse the valid PMS RANDOM_PLAYABLE permutations when consecutive plays have the same chord constraints, and shorten the scan needed to read the selected permutation.
  
  Generate replay gauge histories from one simulation and find the closest notes for NONSTOP course inputs with a binary search.
- 34a85f2: Resolve ruleset facts for unplayed course stages without preparing audio, rendering, or playback state.
- bda45e3: A difficulty table's course read from `md5` now takes its stages' titles from the header's `song_title` (an extension some tables such as Stardust add) instead of the `course N` placeholder, so a stage that is not in the library shows its song.
- Updated dependencies: `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.18.0

### Minor Changes

- a15f307: Add LR2's mania chart options and GUIDE SE, follow LR2's HAZARD, lane options and STOP handling more closely, and keep each stage's rules in NONSTOP stitching.
  
  - Add beatoraja's GUIDE SE to the audio session contract: `AudioSession.playGuideSound`, called with the judgment's sound (`resolveGuideSound`, `GUIDE_SOUNDS`) as the engine judges. The `judge-combo` effect says when its POOR takes no note.
  - Add LR2's mania option GAMBOL under LR2 rules: `PlayerOptions.lr2Gambol` (1 or 2) fixes the judge windows at VERY HARD, or with GREAT and GOOD narrowed to 12 ms, as the chart opens and at each NONSTOP rank object. Replays record it as `play.lr2Gambol`, and replay simulation applies it.
  - LR2's HAZARD (`DEATH`) now needs HP 80 or more at the end of a single chart to clear, as LR2's CheckClear checks it like GROOVE, so a mine can leave a surviving run FAILED. The new gauge pick `DEATH-CORRECTED` is the same gauge clearing by survival; other rulesets read it as their DEATH, and LR2 PRACTICE offers it so players can try the survival clear border. `GaugeSpec` takes an optional `clearBorder`.
  - Add LR2's mania chart generators ADD NOTES, LOUDNESS, ADD LONGNOTES and ADD MINES: `PlayerOptions.lr2Mania` holds a rate per generator, and one seed feeds every draw. Replays record `play.lr2Mania` (rates, seed, counts) with the generated chart. ADD NOTES and LOUDNESS are classified `no-save`, ADD LONGNOTES and ADD MINES `light`.
  - LR2's nine-key S-RANDOM and CONVERGE can now place a note on the 2P scratch, outside the PMS playfield, as LR2's inclusive draw does (`randomizeSRandomNotes` and `randomizeLR2ConvergeNotes` take an `outside` destination). The corrected `S-RANDOM-CORRECTED` and `CONVERGE-CORRECTED` keep to the nine keys; the corrected CONVERGE is classified like CONVERGE. `randomizeLR2ConvergeNotes` also takes `targetOutside` for LR2's 2P target past the keys.
  - Add LR2's mania option SOFTLANDING as the scroll modifiers `SOFTLANDING-1` and `SOFTLANDING-2`: a scroll factor between a half and double is drawn at each measure, and at LEVEL 2 at each note and mine as well. Only the scroll changes; note times and judgment stay as written. Replays record the drawn `play.scrollModifierTimeline` and play it back.
  - RANDOM is no longer a source-qualified option: LR2, beatoraja and AC all shuffle the keys once for the whole chart, so it is one bare value, and AC's S-RANDOM resolves to LR2's (`lr2:S-RANDOM`), which places notes the same way. Older values `lr2:RANDOM`, `beatoraja:RANDOM`, `____:RANDOM` and `____:S-RANDOM` still resolve, through the new `canonicalOptionValue`; the new `optionValueSources` names the sources a value belongs to (`lr2:S-RANDOM` is LR2's and AC's).
  - Add `resolveNonstopSongInfoState` and `NONSTOP_SONG_INFO_FADE_SECONDS` to `@be-music/player-engine/course`, which tell which stage's song a stitched NONSTOP play shows at a moment and how far its crossfade from the previous stage's has gone. `stitchNonstopCourse` now records each stage's song (`NonstopStitchStage.songInfo`: title, subtitle, artist, genre) for the play screen.
  - NONSTOP stitching rule version 4 keeps each stage's own rules, which the stitched chart lost or changed before:
    - A BMS stage in a course stitched as bmson (one with a bmson stage, CN / HCN, or more than 3,843 keys) no longer plays its keysounds polyphonically or draws its layer images' black opaque.
    - `#DEFEXRANK` now applies in BMS output too, the first stage's to the chart and a later stage's from its switch.
    - A stage's `#EXRANKxx` changes (channel `A0`), 97 / 98 volume changes and `#SCROLL` / `#SPEED` changes are kept within its window; the rank changes come as the new `bms-exrank-change` stage-rank table, which only the `lr2` ruleset applies, and a later stage starts at full volume and a scroll of 1.
    - Each stage's mines explode with its own `#WAV00` (`NonstopStitchMap.landmineSampleKeys`, passed to the new `landmineSampleKeys` player option); before, no mine sounded.
    - A negative-BPM reversal inside its stage's window now freezes the rest of the play as LR2 does, instead of the notes, BGM and STOPs past it being played and judged as ordinary ones.
    - Replays keep their recorded rule version, so earlier runs stitch as they did.
    - `stitchNonstopCourse` now also gives each stage's `#BACKBMP` (`NonstopStitchStage.backBMP`, through `assetPath`) and sets the stitched chart's `#BACKBMP` to the first stage's.
  - Add `hasRandomMixFirstStage` to `@be-music/player-engine/course`, which tells whether any chart of a RANDOM MIX pool can be stage 1 under the draw settings (the BPM range and limits), reading BPMs only until it finds one. Add `RandomMixConditions.allowBPMChanges` (default `true`) and `RandomMixStageOptions.allowBPMChanges`: a chart whose BPM changes can be stage 1, and the BPM limits and range read its max BPM.
  - Fix a NONSTOP course of four or five BMS stages that failed to stitch (`id-space`) when its keysounds or BGA keys together went past the 3843 keys BMS output holds; a 7-key chart commonly uses 800-1,300 keysounds, so four or five of them often did. From stitching rule version 3, `stitchNonstopCourse` stitches such a course as bmson instead, as it already does for a course with CN / HCN long notes. A course that stitched before stitches as it did, and earlier rule versions still refuse it, so existing replays are unchanged. `RandomMixConditions` now takes one `keyMode` in place of the `keyModes` set: LR2 draws a RANDOM MIX in one key mode, and a course plays in one lane layout. `normalizeRandomMixConditions` reads a stored `keyModes` set as one key mode (7 keys when the set holds them, else its lowest).
  - A NONSTOP RANDOM MIX now takes 1-99 stages, as an EXPERT one does, instead of at most five; it still has no endless count, which `resolveRandomMixCount` reads as five stages. `RANDOM_MIX_NONSTOP_MAX_COUNT` is removed, and `isRandomMixKept` now keeps any counted draw, however long. `createRandomMixCourse` gives a NONSTOP draw the default connection after every stage, past the five LR2's course maker sets and the ten an LR2 course hash holds. `parseLR2CourseFile` and `serializeLR2CourseFile` take `options.maxStages`: reading defaults to the five stages LR2 plays and reads every stage with `Infinity`; writing defaults to every stage and writes only the first `maxStages` when given. `withNonstopConnection` keeps a long course's connections past the ten the hash holds.
  - Add `classifyPlannedAssists` and `resolvePlannedRecordPolicy` to `@be-music/player-engine/records`: the record consequence of the options a play is about to start with, through the classifier and resolver a finished play's record goes through, with chart-dependent findings reported as conditional.
  - Add `resolveReplayGaugeHistories` to `@be-music/player-engine/replay`: a replay's gauge under each gauge of its ruleset, re-simulated one gauge at a time, for a result screen that steps its gauge graph.
  - Add the battle selection `SP-TO-DP-CORRECTED`, LR2's SP TO DP without DP FLIP on a DP-TO-SP merge; it resolves to `SP-TO-DP` (`isSPToDPBattleMode` tells both apart from the other modes).
  - Award FULL COMBO when beatoraja HAZARD supplies the clear lamp, while keeping the existing failure, assist and combo rules.
  - Fix a beatoraja seed putting mines and hidden notes on other lanes than beatoraja does under S-RANDOM, H-RANDOM, S-RANDOM-EX, ALL-SCR, PMS CONVERGE and S_RANDOM_PLAYABLE: a timeline's lanes without a note now go to the lanes past the jack threshold first, as beatoraja places them. DP ALL-SCR also takes the lowest-numbered lane on 1P and the highest on 2P, where a released long note used to change its pick.
  - Apply chart BASE-SPEED to playback while keeping player tempo, practice eligibility and replay tempo changes relative to that rate.
  - Preserve chart load warnings on prepared charts when applying gameplay options.
  - Fix a generic bmson keyboard chart playing a course on the 7K or 5K class gauges: the course now picks the KEYBOARD (24K) set, as a single play of the chart does.
  - Preserve charatbeatHDX BGA placement in replays and in NONSTOP stage windows.
  - LEGACY NOTE on a chart without charge notes or backspin scratches is no longer classified as an assist, and LN REMOVE that removed long notes is now classified as one: live plays record `play.longNoteModifierChangeCount` for LEGACY NOTE and LN REMOVE, which until now was stored only for the long-note additions. A LEGACY NOTE replay without the count still reads as assisted.
  - Reproduce LR2 beta3’s 14 KEY scratch avoidance for S-RANDOM and CONVERGE, including the effect of equal-time object order on the eligible key lanes.
  - Fix LR2 two-player BATTLE leaving the 2P player without mines when both players pick the same lane option: LR2 copies the arranged 1P lanes to 2P mines included, so `preparePlaybackChart` takes `twoPlayerMines` to copy them too.
  - Fix a mine ending an LR2 course run on a GROOVE or EASY pick: LR2 holds mine damage at 2% for those picks in a course too, and so does the course gauge now.
  - NONSTOP stitching writes no `#STOP` for a stage's negative `#STOPxx`: the time LR2 takes back for it is already in the stitched note times.
  - Fix LR2 gauges running on a fractional TOTAL: under LR2 rules `#TOTAL` and the default TOTAL are truncated to an integer and a value below 1 takes the default, as LR2 keeps TOTAL in an int, so a GROOVE or EASY result near the 80% border matches LR2.
  - Speed up beatoraja S-RANDOM by reusing the unheld lane lists and ordering empty, mine-only and hidden-note destinations once per row while preserving seeded arrangements.
  - Fix a single-play chart being recorded as assisted because of the Random 2P option, which arranges nothing on it: a beatoraja or AC lane option on 2P now counts only on a chart with a 2P side, as beatoraja builds its 2P modifier only for two-player modes. LR2's 2P SCATTER and CONVERGE still cap the lamp on any chart, as in LR2.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-parser@0.7.2`, `@be-music/chart-source@0.8.0`

## 0.17.0

### Minor Changes

- 7681fe4: Make a RANDOM MIX one draw, and leave FREE ZONE out of the NONSTOP long-note check.
  
  - Remove `loops` from `RandomMixConditions` and the `RANDOM_MIX_MAX_LOOPS` export: a RANDOM MIX is one draw. `normalizeRandomMixConditions` drops a stored `loops`.
  - A NONSTOP stitch no longer switches to per-note bmson long-note types because of a stage's FREE ZONE notes, which are not long notes.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/chart-parser@0.7.1`

## 0.16.0

### Minor Changes

- 0f3c127: Record each input's source, narrow a RANDOM MIX by conditions, and estimate a missing #DIFFICULTY.
  
  - Replays now record the physical input of every press and release (#605): `play.inputSources` lists each source once (`kind` `key` / `button` / `turntable`, a coarse `device` `keyboard` / `controller` / `touch`, a normalised `label`, and a turntable's `direction` `up` / `down`), every `ReplayInputEvent` names one by its required `source`, and `tokens` is gone. `play.analogScratch` optionally names how a host turned an analog turntable axis into presses. `parseReplay` checks unique ids, sources that resolve and turntable directions, and rejects replays recorded before input sources instead of guessing. A source never carries device-identifying data.
  - Under beatoraja the scratch rules now follow `JudgeManager`'s `sckey`, in the live judge core and in `simulateReplay` alike: a back-spin scratch ends on a press from another source than the head's (also under That-Which-Must-Not-Be-Named), a release of the head's own source that would judge POOR ends it as a POOR, and a scratch LN is let go only by its head's source. A scratch hold started by a source with no counterpart on its lane (a touch zone, a controller button) plays a lenient rule: any fresh press ends the back-spin scratch. LR2 is unchanged. `ScratchSpin` is now for display only.
  - New on `@be-music/player-engine/lanes`: `InputSource` and its `InputSourceKind` / `InputSourceDevice` / `TurntableDirection` types (also on `./signals`), `createInputSourceTable`, `inputSourceKey`, `isSameInputSource`, `keyboardInputSource`, `hasScratchCounterpart`, `endsBackSpinScratch` and `releasesScratchHold`; `isReverseScratchSpin` is removed. New on `./replay`: `parseReplayInputSources`, `parseReplayAnalogScratch` and `UNKNOWN_INPUT_SOURCE`. The `lane-input` and `kitty-state` commands take an optional `source` for controllers and touch, `PlayerOptions.replayInputSources` passes a replay's table with `replayInputs`, and `recordReplay.analogScratch` records the analog algorithm.
  - Add the RANDOM MIX conditions and a draw one stage at a time to `@be-music/player-engine/course`: `RandomMixConditions` (including `estimateDifficulty`, which narrows a chart without `#DIFFICULTY` by `RandomMixCandidate.estimatedDifficulty`) with `normalizeRandomMixConditions`, `matchesRandomMixConditions`, `filterRandomMixCandidates`, `listRandomMixKeyModes`, `resolveRandomMixCount`, `isRandomMixKept`, `drawRandomMixStage` (which reads a chart's BPMs only for the charts it walks, with randomness passed in) and `createRandomMixCourse`. `CourseRun` takes `{ endless: true }` for a run without a last stage, to which a host adds stages with `appendStage`.
  - Add `estimateDifficultyFromNames`, which reads the `#DIFFICULTY` (1 BEGINNER … 5 INSANE) a chart that names none suggests from its subtitle, the bracketed parts of its title, its bmson chart name and its file name (`[SP ANOTHER]`, `_hyper`, `7a`, `SPH`, `EX2`), `estimateDifficultyFromNoteCount`, beatoraja's note-count fallback (under 250 notes BEGINNER … 2000 and over INSANE), and `resolveDisplayedDifficulty`, which returns the declared value or an estimate with its `basis` (`chart`, `names` or `notes`). Both are exported from `@be-music/player-engine/display`; the rules were tuned on charts that do name their difficulty, where they agree with the declared value 97% of the time (the note count, 60%).

## 0.15.1

### Patch Changes

- b46629e: Allocate less in the judge loop and on each key press.
  
  - The judge loop allocates far less per frame: it no longer builds empty due lists, sorts empty long-note and HCN maps, or allocates AUTO SCRATCH closures on frames where nothing falls due. Play notes and mines now carry every field from creation in one order (absent fields are `undefined`), and the head-only long-note modifier clears tails by assignment instead of `delete`, so V8 keeps them in one hidden class instead of dictionary mode.
  - A play with a UI no longer builds the judge cores' `trace` effects, which only the terminal log writes and a UI play discarded on every judgment. The manual and AUTO judge configs take a new optional `omitTraceEffects`; absent, traces are emitted as before. A key press also allocates less: the re-press set and held long-note list are built only when a long note is held, the LR2 re-judge chain is called directly instead of through a closure, the judge-reach bounds no longer build an array per press, and old lane-hold spans are pruned in place instead of with `splice`.

## 0.15.0

### Minor Changes

- f3900b2: Add configurable lane bindings and physical-input replay metadata.

  - Accept `LaneModeOptions.laneKeys` in lane preparation and 7-to-9-key conversion. Export `LANE_KEY_CONFIG`, `laneKeyLabel`, and their types so hosts can build key configuration screens for 5 / 7 / 10 / 14 KEY and 9 KEY layouts.
  - Include Space in the default 1P scratch input tokens alongside Left Ctrl; hosts retain ownership of pause shortcuts.
  - Accept an optional `code` on lane-input and key-state commands and preserve it on replay input events. Record START / SELECT through the new `control-input` command and `play.controlInputs`.
  - Keep physical-input metadata diagnostic: replay simulation and rejudging ignore it, and older replays without it remain readable.
  - Publish scratch direction through UI commands so hosts can animate turntable input without changing judgments.

## 0.14.0

### Minor Changes

- 93e1107: A back-spin scratch (a CN / HCN on a scratch lane) under beatoraja and That-Which-Must-Not-Be-Named now has its tail judged on a reverse spin instead of the release, as beatoraja does: a release no longer settles it, and a tail never spun back is a missed POOR. LR2 keeps playing every long note as an LN.
  
  Each scratch press carries its spin (`'cw'` / `'ccw'`): the `lane-input` command takes a controller's reported direction, keys follow the odd-even rule over the scratch lane's keys (Shift, then Ctrl or Option / Alt), and replays record it as `spin`, so replays and the replay simulator reproduce the tail. Input with no direction (a touch lane sends `spin: null`, or an ANY KEY press from a non-scratch key) turns a BSS back with any fresh press, so touch players can clear BSS tails.
  
  New exports on `@be-music/player-engine/lanes`: `createScratchSpinByToken`, `resolveScratchSpin`, `isReverseScratchSpin`, `isScratchSpin` and the `ScratchSpin` type (also on `./signals`); `LaneBinding` gains `inputKeys`.
- ac96c70: A hell charge note (an HCN, a hell-charge back-spin scratch included) now reports its gauge ticks to the UI: the judge core sends a `hell-charge` command (`channel`, the head's `beat`, `state`: `'gaining'` / `'draining'` / `'passed'`) each time the note switches between filling and emptying the gauge, and once its tail has passed. A replay sends the same commands as the play it records, and a replay seek announces the notes passing the judge line again. The `PlayerUIHellChargeState` type is exported from `./signals`.
- bc1d2e3: PRACTICE can loop its range in place, measured in bars:
  
  - With `practice.loop: true` (`PlayPractice.loop`) a practice play goes back to its start where it would end — once every note in the range is judged, or its gauge empties — instead of finishing, as a seek there does: the judge, score, combo and gauge return to the practice settings, the audio stops what still rings, and the host gets a `seek` UI command and a frame of the next generation. The play then ends only at an interrupt.
  - The lead-in and the end are measured in bars instead of seconds, so they line up with the music: a practice play starts at the head of the bar before the one the range starts in (the chart's start in the first bar) and ends, or loops, at the head of the bar after the one its END TIME lies in, read from the resolved chart's bar lines through BPM changes, `#xxx02` measure lengths and stops (`resolvePracticePlayWindow`). The prepared chart reports the start as `practicePlayStartSeconds`. Without an END TIME the play still runs 1000 ms past the chart's end; beatoraja uses 1000 ms on both sides.

## 0.13.0

### Minor Changes

- 661a60e: Add ANY KEY (That-Which-Must-Not-Be-Named PC's assist, #751) as `PlayerOptions.anyKey`: each press takes the nearest unjudged note in reach on any lane, the scratch included, a chord takes as many presses as it has notes, and a long note stays held until the key that took its head comes up. The replay records `play.anyKey` and keeps each key's own lane in `inputs`, and replay playback and `simulateReplay` route the presses again by the same rule, so they agree. `classifyReplayAssists` classifies it `any-key` from the `____` source as `no-save`, so a play with it keeps no record and is stored unranked.
- 232d977: Assisted plays no longer count as ordinary records. `@be-music/player-engine/records` adds one deterministic resolver: `classifyReplayAssists` classifies each recorded option by its own source (LR2, beatoraja or That-Which-Must-Not-Be-Named) as `light`, `assist` or `no-save`, and `resolveRecordPolicy` / `resolveReplayRecordPolicy` give each judge ruleset's consequences. LR2 caps the lamp at EASY and keeps separate lamps for D-BATTLE, SP TO DP and EXTRA MODE, beatoraja awards LIGHT ASSIST EASY or ASSIST EASY, `____` awards ASSIST EASY, and all three keep only the lamp and play count. `applyRecordPolicyLamp`, `resolveAssistClass` and `resolveCourseRunAssistClass` are exported too. `mergeBestRecord` takes an optional policy, `courseRunKeepsRecord` refuses a run with an assisted stage, `checkReplayEligibility` returns the play's `assistClass` and marks a `no-save` play unranked, and `checkCourseReplayEligibility` marks an assisted run unranked as `assist`.
  
  LIGHT ASSIST EASY is a clear lamp of its own, between ASSIST EASY and EASY, and beatoraja's ASSIST EASY gauge now clears on it, as beatoraja does. Stored lamp ranks are append-only: ranks 0 to 9 keep their lamps and LIGHT ASSIST EASY is 10. Compare lamps with the new `clearLampOrder`, `compareClearLamps` and `compareClearLampRanks`, because `clearLampRank` is no longer an order.
- ebc8500: A chart's gameplay options now take effect, and the play records them in `chart.chartPlayOptions` (`PlayerOptions.chartPlayOptionProgram` replays a recorded program):
  
  - `GOOD2BAD`, `GREAT2BAD` and `HELLJUDGE` narrow the judge windows in live play and in replay simulation.
  - The new `applyChartPlayOptions` puts a chart's RANDOM and ADDMINE in place of the player's lane and mine options for a host; when no host prepares the chart (the terminal), the engine applies them itself. A chart-forced arrangement is not counted as the player's lane assist.
  - NOTES: DOUBLE adds a partner on each key note's mirror lane, COPY plays a 5 / 7 KEY chart as 10 / 14 KEY with the 2P side its mirror image (in place of the player's battle conversion), and DBLCOPY does both. `preparePlaybackChart` takes the conversion as `chartNotes`; a course stage leaves COPY out to keep its key mode, and `chartProgramCopiesChart` with `RecordPlayKind.chartCopyLeftOut` keeps such a stage out of the chart's record. `resolveEffectiveChartPlayOptions` narrows a chart's program to what takes effect, and `resolveChartNotesPlayVariant` gives the variant it plays as.
  - `GAMELEVEL` / `EXTRA` select the gauge of a live play in place of the player's pick (both players' in a two-player play), except in a course stage, PRACTICE and a replay. The new `resolveChartGaugeType` in `@be-music/player-engine/ruleset` maps each pair onto the ruleset's own gauges, and the replay records the gauge played.
  - NONSTOP diagnoses these options per stage instead of applying them.
- b4610c1: Replays record chart-authored HIDDEN (including M-SUDDEN), CHANGE-HS and the visual CRAZY options in `chart.chartOptions` version 3, and engine frames publish them in `chartOptions`. Replay parsing accepts versions 1 to 3 and rejects a field or value of a later version than the recording's own, so an older recording never activates them. NONSTOP stage programs carry them too. They change no judgments, score or record eligibility.
- 1897fef: Add the player's dan rank to `@be-music/player-engine/records`, so a host can keep the highest dan cleared per key mode:
  
  - `DAN_RANKS`, `DanRank`, `isDanRank`, `danRankOrder` and `higherDanRank` define be-music's dan ladder, from 十級 through 初段 … 十段, 中伝, 皆伝 and the 発狂 dans up to Overjoy.
  - `resolveCourseDanRank` reads the dan a course certifies from its name, and `formatDanRank` names a rank the same way.
  - `resolveCourseRunDanRank` grants that dan only for a cleared GRADE course, and `resolveDanCourseKeyMode` picks the key mode it counts for.
- 3e5218d: PRACTICE and gauge auto-shift work under every judge ruleset instead of throwing outside beatoraja:
  
  - PRACTICE reads its settings under the judge ruleset: `PracticeRules.gauge` is one of the ruleset's own gauges (`resolvePracticeGaugeTypes`), LR2 reads JUDGERANK on its `#RANK` table and uses TOTAL as is, and AC sets only the gauge. `BeatorajaPractice` / `BeatorajaPracticeRules` are renamed `PlayPractice` / `PracticeRules`, and `BEATORAJA_PRACTICE_GAUGE_TYPES` moves beside `LR2_PRACTICE_GAUGE_TYPES`, `PRACTICE_GAUGE_TYPES`, `isPracticeGaugeType`, `resolveDefaultPracticeGauge` and `practiceReadsJudgeRankAndTotal`.
  - Gauge auto-shift shifts along each ruleset's own gauge ladder (`resolveGaugeShiftLadder`): LR2 EASY, GROOVE, HARD, DEATH and its course gauges, AC ASSISTED EASY to EX-HARD and the class gauges in a course. SURVIVAL TO GROOVE falls back to the ruleset's default recovery gauge from a survival gauge only, and both players of a two-player play shift.
  - `resolveGaugeEndOnFailure` drops its ruleset parameter, and `GAUGE_AUTO_SHIFTS` lists the policies.
  - The replay parser accepts every ruleset's ladder gauges in `gauge.values` and a course carry, so a gauge auto-shift play re-judges under every ruleset.
- baefea2: Re-judging a replay under another ruleset no longer throws or silently drops an option it cannot read, as ADR 0019 decides. `@be-music/player-engine/replay` adds `rejudgeReplay`, `rejudgeReplayRulesets`, `rejudgeCourseReplay` and `findReplayNotSimulatedReason`, which answer `simulated`, `truncated` (a run that ended where its gauge emptied, judged only up to that point under a ruleset whose gauge would have survived) or `not-simulated` with the reason (`gauge`, `custom-judge`). `SimulateReplayOptions` adds `onFailure`, which hears when the survival gauge empties.
- 7ecf531: Add `resolveReplayJudgmentTimeline` to `@be-music/player-engine/replay`: it re-simulates a replay and lists every judgment in scoring order with its lane, note, time and the running combo, EX score and gauge. `simulateReplay` takes an `onJudgment` observer for the same events; observing changes nothing it derives. A replay ghost plays back from this timeline.
- cde3fbe: Play options that name a different algorithm in each source can now carry it, as ADR 0019 decides. `@be-music/player-engine/ruleset` adds the registry `QUALIFIED_OPTION_SOURCES` (RANDOM, S-RANDOM, CONVERGE and the one-player BATTLE) and `splitOptionSource`, `optionValueName`, `resolveOptionSource`, `qualifyOptionValue`, `migrateOptionValue`, `isQualifiedOptionName` and `isKnownOptionSource`; `@be-music/player-engine/lanes` adds `isOnePlayerBattleMode`. A bare value stays the judge ruleset's own, so existing replays keep their meaning.
  
  `beatoraja:BATTLE` and `____:BATTLE` build their source's chart under every judge ruleset, and the assist resolver classifies them by their own source (beatoraja's is LIGHT_ASSIST, That-Which-Must-Not-Be-Named's saves nothing). Replays accept the qualified battle modes, and a course's `grade_random` keeps a qualified RANDOM or S-RANDOM.
  
  Two-player play (`TWO-PLAYER`) no longer fails under beatoraja rules: LR2's BATTLE builds the chart and each player is judged with beatoraja's windows and gauges. Long-note addition (ADD LN / CN / HCN / ALL) no longer fails outside beatoraja rules; the added long notes are judged as the ruleset's own, so CN and HCN differ from LN only under beatoraja rules.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`

## 0.12.0

### Minor Changes

- ec732e0: Trigger every bmson layer on the judged note's input instead of playing shadowed layers as BGM. Preserve layered sound events through NONSTOP composition and expose them on timed notes.
- 31ad44a: Play bmson LN end keysounds on resolved manual releases or held LN tails, and at authored tails in AUTO and AUTO SCRATCH. Preserve tail audio through seeks, replay and NONSTOP without adding judgments. NONSTOP stitch versions 1 and 2 keep an `up` slice as an ordinary judged note, so existing course replays rebuild the same note set.
- c688817: Add a deterministic input-driven SWBGA controller and publish its active frame in `PlayerUIFramePayload.keyBoundBGA`. Handle fresh presses, timed and held lifetimes, replay frame spacing, manual seek resets and AUTO/AUTO SCRATCH visual inputs without changing judging or recording.
- 1618b3e: Preserve each NONSTOP stage's BGA RGB and alpha history through FIT timing and crossfades. Allocate independent ARGB definitions in the stitched chart, retain alpha zero and reset unconfigured stages to opaque white.
- af3fa9a: Preserve SWBGA frames, image dependencies and selection windows through NONSTOP composition, including long internal bmson ids. Seed trimmed stages, apply FIT to animation and movie clocks, and expire bindings and animations at stage boundaries. Accept host-remapped selections and forward them to UI adapters without changing judging or recorded input.
- a69f267: Bind and judge generic bmson keyboards as 1–70 normal keys on one side, preserving the declared layout through AUTO, replay parsing, fingerprinting and same-layout NONSTOP composition. Keep beat-specific conversions unavailable and diagnose incompatible generic course stages.
- adf3a66: Preserve BGA opacity channels `0B`–`0E` when stitching NONSTOP stages, carry effective values from trimmed leading intervals, and restore opaque defaults for stages without commands. Expose independent stage histories as `NonstopStitchStage.bgaOpacity` on the stitched clock for BGA crossfades, retaining FIT/STOP timing without changing judged notes or rank inputs.
- 8499e3a: Expose deterministic bmson BGA event playback driven by real judgments, ordered image alternatives and chart-time intervals. Publish active frames to hosts and rebuild exact AUTO/replay trigger history on seek without changing score, audio or replay input data. Compose NONSTOP event programs with stage-specific resources, trimmed ALWAYS phase, FIT time and stage-boundary expiry.
- 817e848: Add an opt-in bmson zero-total no-recovery policy shared by live play, replay simulation and course gauges. Preserve legacy replay defaults and keep affected runs out of ordinary best records and ranking comparisons.
- 0ff0eab: Publish chart text on UI frames, including judgment-driven TEXT00 overrides and deterministic pause, seek, restart and reversal behavior. Keep playback open for late text cues.
  
  NONSTOP retains stage-owned text programs, including trimmed selections, per-stage TEXT00, FIT timing and empty-stage clears. Hosts pass the stitch map’s text program through `chartTextStages`.
- 9a70860: Publish chart-authored HI-SPEED on chart-time frames and preserve accepted effective operations in replays. Pause, seek and reversal reproduce the display state without changing judgments, audio tempo or record eligibility; unsupported declarations emit diagnostics.
- 1a8aa70: Honor chart-authored HDX CN/HCN before filling undefined user or course modes. NONSTOP stitch version 3 preserves BMS CN/HCN through per-note types while retaining historical stitch versions for replays.
- 6a4963a: Preserve stage-owned effective chart options and diagnostics through NONSTOP composition, including FIT timing, trimmed initial selections, source reversal and empty-stage clears. Cut-out stage replays retain the owned display program on their local clock without scaling FIT twice.
- b955178: Add opt-in PLAYER header execution and COUPLE without duplicating authored banks. Record effective modes, simulate each two-player side with its own gauge, and exclude two-player recordings from single-player submissions.

### Patch Changes

- d61020f: Preserve EXBMP-only filenames and BGA sub-region dependencies when stitching NONSTOP courses. Remap each stage's resource ids and asset paths, retain authored color fields and crop placement, and include dependency ids in the stage map. Resolve dependency graphs iteratively, isolate cycles and report id-space exhaustion when a referenced source cannot be allocated.
- 32c7fb5: Keep full bmson resource identities in playback diagnostics for samples beyond the two-character BMS key capacity.
- 3a1e5da: Keep effective EXWAV filenames and remap WAVCMD parameters and EXWAV definitions into separate NONSTOP stage resource slots.
- 7ea3be3: Preserve each NONSTOP stage's VOLWAV and existing intrinsic slot gain in the stitched chart instead of dropping it or rounding fractional percentages.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.11.0

### Minor Changes

- 3b3312a: Add optional full-combo eligibility to engine summaries and replay results so empty POOR combo breaks in beatoraja FIVEKEYS/PMS cannot earn FULL COMBO, PERFECT or MAX. Keep shared results, records and course lamps consistent with replay re-simulation.
- 3c7615e: Expose authoritative HCN active/damage lane state and judged-note counts in UI frames so skins can follow the existing judge across manual play, AUTO, replay, and seeks without another simulation.
- e6ea4d2: Move Node audio playback to `@be-music/player-node-audio`, removing the engine's audio renderer and Node audio dependencies. Supply `createAudioSession: createNodeAudioSession` for Node playback; an omitted factory or an unavailable adapter now plays silently. Audio factories receive the engine's resolved chart, and hosts can supply `loadAudioSampleDurations` for active-audio diagnostics. Import PCM sinks from `@be-music/player-node-audio/audio-sink`.
- 4c9665d: Align LR2beta3 mines with strict ahead-only GREAT press reach and held crossing, retire passed mines immediately, and count one POOR/BP per hit without breaking combo or adding normal judgment damage. Add optional minePoor counts to summaries and replay/course results so mine hits do not hide unjudged notes in course BP.
- 34ae095: Resolve lane-option key domains from the complete play-mode table, including five-key and both nine-key encodings. Accept optional prepared channel bindings to distinguish sparse PMS layouts while excluding scratch, wheel and the other side.
- 745a0db: Rename the That-Which-Must-Not-Be-Named ruleset identifier to `____` and its rank and gauge exports accordingly. Replays now write `____` and `____/0`; previous identifiers are not supported or migrated.
- a82ec63: Allow bmson stages in intended-placement NONSTOP courses, emitting bmson IR for mixed courses with preserved slices, BGA layers, long-note modes, mine damage, per-stage judge-rank units and TOTAL units. LR2 placement stays BMS-only.
- ad6bba3: Add course replay playback helpers to `@be-music/player-engine/replay`: `listCourseReplayStageCharts` and `matchesCourseReplayStageChart` name and match each stage's chart (SHA-256, then MD5, then chart fingerprint), and `planCourseReplayPlayback` lists the stage replays a course replay plays back, up to the first stage given up or failed, so a host can replay a whole course stage by stage.
- 4b5714d: A single play that failed or was given up mid-way no longer records a BP that leaves out the notes it never judged: `recordPlayFromResult` and `recordPlayFromSummary` now count them, as LR2 and beatoraja do, and the course-stage variants reuse them so a stage counts them once. A mine POOR, which LR2 counts in POOR, is not taken for a judged note.
  New `abortedRecordPlayFromResult` reads what a single play given up with ESC contributes to its record (FAILED, the notes never reached in its BP, nothing when no note was judged), and new `resolveRulesetResultMissCount` gives a simulated result's BP with the same rule.
- 48f2fe2: Random-course filters read beatoraja's `score.` and `information.` columns: `CourseChartRecord` takes a `score` row (the best record: `clear` in beatoraja's numbering, `exscore`, `combo`, `minbp`, `playcount`, `notes`) and an `information` row (`n`, `ln`, `s`, `ls`, `total`, `density`, `peakdensity`, `enddensity`, `mainbpm`), and a chart without one reads NULL in its columns as beatoraja's outer join gives. A column only one table has can go unqualified (`playcount > 0 ORDER BY playcount DESC LIMIT 10` now parses), and columns be-music has no source for (`scorelog.*`, `score.epg`, …) stay unknown columns. New `beatorajaClearType` and `createCourseChartScore` map a best record onto the `score` row. Column expressions now carry their `table`.
- 73a8273: Add the automatic judge timing, a mode `judgeTimingAutoAdjust: 'OFF' | 'BEATORAJA' | 'LR2-ON' | 'LR2-SILENT'` that runs under every judge ruleset: `BEATORAJA` is beatoraja's calibration, and LR2's ON and SILENT follow LR2 beta3: every PGREAT to BAD hit of a normal note adds its offset to a sum, and once per judging pass with more than nine hits the timing moves 1 ms by the sign of the sum; misses, empty POORs, long notes, AUTO, replays and a two-player BATTLE never adjust. Each step goes to the replay's `play.optionChanges`, and the mode to `play.options`. `@be-music/player-engine/display` exports `JudgeTimingAutoAdjust`, `JUDGE_TIMING_AUTO_ADJUST_MODES`, `resolveJudgeTimingAutoAdjust` and `isLR2JudgeTimingAutoAdjust`. A judge-combo effect marks a long note's judgment with `longNote` and a BAD carries its instant (#777).
- b81e106: Add the play options of LR2, beatoraja and AC. Each is applied in live play, recorded in the replay and applied again by replay simulation:
  
  - Independent AUTO SCRATCH sides, long scratch notes included, with helpers resolving the assisted sides and channels.
  - Source-specific LEGACY NOTE and LN REMOVE, applied before judging with head timing and keysounds kept.
  - EX-HARD independently of DEATH and HAZARD (not a new pick under LR2 beta3), and source-specific ASSIST EASY and ASSISTED EASY gauge tables, with their selected and effective names in the replay.
  - beatoraja's judgment algorithms (combo, duration, lowest), CUSTOM JUDGE window rates and judge display timing, and LR2 CONSTANT scrolling.
  - The lane arrangements R-RANDOM, SPIRAL, H-RANDOM with its BPM threshold, LR2 and PMS CONVERGE, ALL-SCR, RANDOM-EX, S-RANDOM-EX, PMS playable RANDOM and S-RANDOM, LR2 SCATTER in both its distributed and corrected nine-key modes, and BATTLE's SYNCHRONIZE and SYMMETRY RANDOM, with source seeds and fixed lanes.
  - beatoraja's chart modifiers (mine REMOVE, ADD RANDOM, ADD NEAR and ADD BLANK, long-note generation with ADD LN, CN, HCN and ALL at a rate, scroll REMOVE and ADD, EXTRA NOTE, 7 TO 9 and LN MODE for undefined long notes) and LR2 EXTRA MODE, each recording the effective chart so a replay never rolls it again.
  - beatoraja's gauge CONTINUE, SURVIVAL TO GROOVE, BEST CLEAR and SELECT TO UNDER, and LR2's P.ATTACK and G.ATTACK gauges with their course behaviour; a grade course resets EASY and G.ATTACK to GROOVE.
  - LR2 SP TO DP (with DP TO SP and 9 TO 7 on double-play and nine-key charts) and D-BATTLE, beatoraja BATTLE and BATTLE AS, and two-player play (LR2 BATTLE, COUPLE on a double-play chart, and AC two-player play), each player judged on its own side with its own gauge; the replay records the 2P gauge and result (`play.gauge2P`, `results.secondPlayer`).
  - beatoraja PRACTICE: a chart range played from a chosen gauge, TOTAL and judge rank, without a replay.
  
  Replays record the source option snapshot and the chart-timed option changes (several at one chart time included) apart from the scoring policy, with lossless option-state parsing, reconstruction and diff helpers.
  Options that only transform the chart are accepted under every judge ruleset, each with its own source's chart support: scroll REMOVE / ADD, mine REMOVE / ADD, beatoraja EXTRA, LR2 EXTRA MODE, 7 TO 9, automatic display timing, and the SP TO DP, D-BATTLE and BATTLE AS chart constructions. BATTLE keeps its LR2 meaning (two-player play), and the judge rules still come from the ruleset (#774).
  A stitched NONSTOP course keeps the last TOTAL declared across it, as LR2 does (stitching rules version 2; version 1 keeps the last stage's for existing replays).
- 603b23a: Preserve each stitched NONSTOP stage’s POOR BGA display mode for the host compositor.
- 5f7e4a6: Add LR2's RANDOM MIX draw to `@be-music/player-engine/course`: `drawLR2RandomMix` draws a course by stage count, level limits, BPM limits, a BPM range around stage 1's max BPM and a favorite level, one stage per song folder, as LR2's `WriteRandomCourse` does, with the randomness passed in so a draw is reproducible. `LR2RandomMixSettings` with `DEFAULT_LR2_RANDOM_MIX_SETTINGS`, `LR2_RANDOM_MIX_SETTING_RANGES`, `stepLR2RandomMixSetting`, `normalizeLR2RandomMixSettings` and `resolveLR2RandomMixSettings` hold the settings LR2's buttons 260-266 edit.
- cf6ed23: A running play can seek without starting again: a `{ kind: 'seek', seconds }` input command moves an AUTO play, a replay or a manual play to another chart second, and `startAtSeconds` starts a play there as its first seek. The engine rebuilds the judge state from the chart's start (AUTO and replays judge the notes before the target again, a manual play skips them without scoring), so the score, gauge, combo and max combo match a play from the start. It restores the long notes held across the target and the sounds still ringing there through the audio session's new optional `seek` and `triggerEventAt(event, offsetSeconds)`, applies the volume changes and recorded tempo changes before it, re-bases chart time on the play clock (`TempoClock.rebase`), keeps a paused play paused, and clamps a given-up replay to its recorded end.
  The UI gets a `seek` command with a snapshot of the summary and the judgments before the target, the long notes held across it and a frame at the target. Frames carry a seek `generation` and the `clock` their chart time holds at, and the summary carries `combo` and `maxCombo`.
  A play that seeks records no replay. A course run that seeks becomes practice while keeping its stage progression and its gauge and combo carry (course stage outcomes are kept apart from replays), and a practice course exports no replay.
  `waitForStart` holds chart time and audio until a `{ kind: 'start' }` command, so a host can prepare the engine during loading and pick the seek position before the chart starts.
- cf6ed23: `checkReplayEligibility` and `checkCourseReplayEligibility` accept every play except a fully AUTO one and a log without fingerprints, and the Leaderboard decides what it shows (#788). A single play given up with ESC is eligible (a course run still is not when it gave up on any stage but the last one played), and a play at another tempo, a course stage sent on its own or a run of an unreleased course is accepted with the reason it does not rank in `unranked` (`ReplayUnrankedReason`, `CourseReplayUnrankedReason`). `ReplayIneligibleReason` drops `aborted`, `tempo` and `course-stage`, and `CourseReplayIneligibleReason` drops `tempo` and `unreleased`.
- d79fdec: Add randomizeSRandomNotes as a deterministic, runtime-neutral lane helper with injected randomness. Preserve active LN destinations, use LR2 free-lane placement and beatoraja's 40 ms/oldest-lane constraints, and return resolved channels without mutating inputs.

### Patch Changes

- 029de26: Count CN and HCN tails when deriving beatoraja TOTAL and gauge recovery, including default TOTAL and HARD/EX-HARD recovery limits. Charge-note charts no longer recover up to twice as fast; live play and replay simulation share the corrected count. LR2 counting remains unchanged.
- cf5adb5: Use beatoraja's five-key, seven-key, PMS and keyboard gauge tables, including mode-specific borders, recovery, damage and keyboard default TOTAL. Preserve PMS's maximum of 120 in live frames while recording and simulating replay gauge results as percentages, so skins and stored results use their expected units.
- 5dbb42c: Scale beatoraja BAD windows above 100% judge rank instead of clamping them to the unscaled limits. VERY EASY and extended-rank BMS/bmson charts now judge the wider BAD range consistently in live play and replay simulation, while PMS retains its fixed BAD limits.
- 8fb8503: A tap BAD under LR2 now reuses the same press to judge the next tap on that lane at its own timing, stopping after a non-BAD or long-note head. This corrects EX score, combo, gauge and replay-derived results on dense patterns.
- 33e0641: Re-simulating a course replay is about five times faster: `simulateCourseReplay` no longer deep-clones each stage's whole log to swap in its carry-in, and copies only the path down to `play.course` instead (`simulateReplay` never writes to the log it reads). The course log passed in stays untouched.
- b071963: Course chart filters with `LIKE` evaluate faster: the ASCII case fold returns text without capitals as it is and folds ASCII-only text with `toLowerCase`, keeping the letter-by-letter fold only for text with non-ASCII characters. Matching is unchanged; the fold was about a third of `evaluateCourseChartFilter`.
- 0f333de: LR2 full combos now receive FULL COMBO before the gauge check, matching LR2 even when empty POORs or a low TOTAL leave the gauge below its clear border. Replay and local record lamp derivation use the same rule.
- 4e1496f: Replay re-simulation is about 13% faster: each time advance walks the lanes as an array instead of a map iterator, skips sorting when it has fewer than two events, checks a mine's due points inline instead of through a fresh closure, and works out each mine's PGREAT reach once instead of on every advance. Results are unchanged.
- e0f29c1: The play loop no longer busy-waits: each 60 Hz tick sleeps its whole remainder in one timer (re-armed if the host fires it early) instead of sleeping 4 ms short and polling the rest with zero-delay timers. The polling kept the thread busy for the last milliseconds of every tick, about 5% of the browser's main thread on a dense chart; a JUDGE is timed by its `pressedAt` and audio is queued ahead of the write head, so nothing depended on the tick landing exactly. Inputs still wake the loop at once.
- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.10.0

### Minor Changes

- ad210fa: Use replay terminology throughout the recording API: import from `@be-music/player-engine/replay` and use `BeMusicReplay`, `parseReplay`, `serializeReplay`, `recordReplay`, and `onReplayRecorded`. Rename judgment and course-chart types and helpers, including `JudgmentKind`, `RulesetId`, and `CourseChartRecord`. The previous names and subpath are removed; serialized records use the replay format identifiers and field names.
  
  Rename the package from `@be-music/player` to `@be-music/player-engine` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-audio-renderer@0.4.0`, `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.9.0

### Minor Changes

- 8a051a5: Provide one resolved-chart and deterministic judging pipeline for live play, replays and score verification.
  
  - Add EXPERT, GRADE and stitched NONSTOP courses, course fingerprints, constraints, random-course filters, course drafting and serialization, carry-over rules, trophies and complete course play logs. Newly created courses start unranked.
  - Add shared `ruleset` and `records` APIs for judgments, ranks, clear lamps, gauges, best records and course records.
  - Record chart/play fingerprints, explicit RANDOM outcomes, recorder identity, early/late counts, input-release capability, display state and ranking eligibility in play logs.
  - Support tempo changes, practice eligibility, immediate survival-gauge failure and an optional post-chart hold for scene outros.
  - Play 24/48-key wheel lanes, negative-BPM reversal, SCROLL/SPEED changes and lane modes using shared chart rules.
  - Match live and simulated results for long-note modes, mines, scratch/FREE ZONE behavior, dynamic judge windows, gauge selection, aborts and key releases. Process timed judgments deterministically at whole-microsecond boundaries.
  - Apply LR2's DEATH gauge table and preserve the default BMP00 POOR image unless POORBGA is 2.
  - Support qualified random-course SQL filters with ordering and limits, reject ambiguous columns, and accelerate simulation with binary searches.
  
  Migration: the root exports the engine; use `/signals`, `/lanes`, `/display`, `/ruleset`, `/playlog`, `/records`, `/course` and `/audio-sink` instead of removed file-based subpaths. Import chart timing and timelines from `@be-music/chart-model`. Use canonical uppercase-abbreviation names and `PlayerOptions` settings/runtime/tuning/debug/recording types. Resolve control flow once with `resolvePlayChart` and pass its chart and random draws to the engine; unresolved control flow without draws is rejected.

### Patch Changes

- Updated dependencies: `@be-music/chart-audio-renderer@0.3.0`, `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/chart-parser@0.3.0`, `@be-music/shared-utils@0.4.0`
## 0.8.0

### Minor Changes

- 73fd398: The engine now tells UI runtimes about long-note holds and about the ruleset a play is judged under, so a renderer no longer has to guess them from lane presses or re-derive the judge windows.
  
  - `PlayerUiCommand` gains `long-note-start` (channel, head beat, and the `ln` / `cn` / `hcn` mode the active ruleset actually plays the note in) and `long-note-end` (channel and a `complete` / `dropped` outcome). They are pushed in autoplay, auto-scratch, and manual play, next to the existing `hold-lane-until-beat` / `release-lane` pair.
  - `PlayerOptions.onRulesetResolved` is called once before playback with a `PlayerRulesetInfo`: the ruleset id, its long-note style, and its judge window tables in µs, after the judge ruleset, the debug window override, and a replay's recorded settings were applied. Under LR2 the tables are the ones in force at the start of the chart; a later `#EXRANKxx` change is not reported.

## 0.7.0

### Minor Changes

- d9958ac: Show empty POORs in the LR2 POOR counter, as real LR2 does.
  
  `RulesetConfig` gains `emptyPoorCountsInPoorDisplay` — a presentation rule, not a scoring one. LR2 is `true`:
  OpenLR2's `ApplyJudgeNote` increments `playerstat.poor` for the empty-POOR branch and LR2 exposes no separate stat,
  so a run judged under LR2 now folds `emptyPoor` into the POOR figure its result screen, BP, and per-judge rates
  read. beatoraja shows an empty-POOR figure of its own and That-Which-Must-Not-Be-Named's counter is unmeasured, so both keep them apart.
  
  `ScoreSummary` gains `emptyPoor` and `@be-music/player-engine/core/scoring` exports `resolveDisplayedPoor`.
  `PlayerSummary` always reports the split; only the display copy folds.
- 202a28b: Drive 24 KEY SP / 48 KEY DP charts end to end — the extended lane channels are now scorable notes, not just a display-mode guess.
  
  `extractTimedNotes` / `extractPlayableNotes` accept objects on the extended lane columns (`1A..1O` / `2A..2O`, plus the matching `3X`/`4X` invisible, `5X`/`6X` long-note, and `DX`/`EX` landmine families), so they land in `summary.total`, get judged, and reach the renderer. `ChartPlayVariant` gains `'24'` / `'48'`, and `resolveSideKeySlot`, `resolveLaneChannels`, and `createLaneBindings` resolve the 24 scratch-less columns per side in ascending channel order. `resolveLr2LaneIndex` returns `-1` for these variants because LR2 skins only define the 20 That-Which-Must-Not-Be-Named lane rects — hosts fall back to their own playfield instead of squeezing 24 lanes into the 7-key table.
  
  FREE ZONE is now variant-aware. Channels `17` / `27` only get the quarter-note FREE ZONE tail on the That-Which-Must-Not-Be-Named families; under `9 KEY` and the keyboard modes they are ordinary key columns, so a tap stays a tap and a `#LNOBJ` tail is no longer shadowed by the phantom one-beat tail. The variant is taken from the new `playVariant` extraction option when the host supplies one (`preparePlaybackChartData` forwards `PlayerOptions.playVariant`), and is otherwise classified from the chart the first time a `17` / `27` object appears.
- 750c47d: Add `resolvePlayVariantLaneChannels` to `@be-music/player-engine/core/lane-layout`: the full lane set of a chart's play variant (5 / 7 / 9 / 10 / 14 / 24 / 48 KEY) in rendering order, whether or not the chart puts notes on every lane. 9 KEY picks the PMS layout when the chart uses `22..25` and the BME layout otherwise, and lanes in use outside the variant are kept.
- 2d7652c: Charge empty POORs from the ruleset's own miss window, and surface the count.
  
  The engine hardcoded LR2's one-second early window for every ruleset and never reported the tally. It now reads the
  active ruleset's miss (`ms`) window — LR2's is early-only (`{0, 1 s}`), beatoraja's reaches 500 ms early and 150 ms
  late — and checks both neighbours of the press so the late side is honoured where a ruleset has one. Whether an empty
  POOR breaks the combo is the ruleset's call too: beatoraja's five-key and PMS rules say yes, LR2 and That-Which-Must-Not-Be-Named say no.
  
  `PlayerSummary` and the UI frame summary gain a required `emptyPoor` field. It is tracked apart from `poor` because an
  empty POOR consumes no note and never reaches EX-SCORE; whether a player's POOR counter displays the two summed is a
  presentation choice, and LR2's does (OpenLR2 `ApplyJudgeNote` increments `playerstat.poor` for it).
- 0103435: Run the selected gauge through the active compat ruleset instead of a hardcoded LR2 groove curve.
  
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
- 9505684: Play long notes the way the active ruleset does, and count their judgments accordingly.
  
  The engine used to read the chart's `#LNMODE` directly and always resolve a long note into a single combined
  judgment. It now maps the chart mode through the ruleset's long-note style first:
  
  - LR2 (`ln`) plays every long note as an LN — one deferred judgment, no CN or HCN, whatever `#LNMODE` asks for.
  - beatoraja (`per-note`) honours the chart: mode 1 is an LN, modes 2 and 3 are CN / HCN.
  - That-Which-Must-Not-Be-Named (`charge`) has no LN — every long note is a charge note (HCN where the chart says 3).
  
  Charge modes score the head on the press and the tail on the release, so one long note contributes two judgments,
  which is what `PlayerSummary.total` (the ruleset's EX-SCORE denominator) has always counted. Under That-Which-Must-Not-Be-Named a broken
  head cancels the tail (`headBadSkipsTail`).
  
  Two timing fixes fall out of this:
  
  - The tail is judged against the exact release instant instead of whichever frame noticed it. At high `speed` a frame
    can span hundreds of chart milliseconds, which quantized a clean release into a GOOD or worse.
  - Holding a charge note past its tail is no longer an immediate judgment: the player has until the tail's late window
    closes to let go, matching the play-log simulator and the reference players.
  
  The end-of-play backfill now counts unjudged notes instead of topping the tally up to `summary.total`, which was
  inventing a POOR for every That-Which-Must-Not-Be-Named charge note whose tail was cancelled.
- 1589105: Select the judged note with the ruleset's own algorithm, and add LR2's multi-BAD collector.
  
  The engine always resolved a press against the note closest in time (beatoraja's non-default `duration` behaviour).
  It now runs the active ruleset's `JudgeAlgorithm`: LR2 and That-Which-Must-Not-Be-Named use `lowest` (the oldest note in reach always wins),
  beatoraja uses `combo` (the press moves to the next note once the current one has fallen out of the late side of its
  GOOD window). LR2's `ignoreLateBadOnLnHead` is honoured too — a late BAD on a long-note head falls through instead of
  consuming the head.
  
  Under LR2, a press now also triggers lr2oraja's `MultiBadCollector`: every other unjudged note on the pressed lanes
  that sits inside the BAD window but outside the GOOD window resolves as a BAD, with the collector's own pruning for
  notes after the consumed one and for long notes before it.
  
  The selection primitives are exported from the ruleset module as `preferJudgeCandidate` and `selectJudgeCandidate`,
  and `lowerBoundBySeconds` is now exported from `@be-music/player-engine/judging`.
- 1c6e7aa: Score with the active ruleset's formula instead of an invented 200000-point curve.
  
  `summary.score` was computed from a made-up model — a 150000-point judge base plus a 50000-point combo bonus that
  capped at a combo of 10 — which matches no reference player. It now follows the ruleset:
  
  - LR2 reports its money score, `floor((4×PGREAT + 2×GREAT + GOOD) × 50000 / notes)`, capped at 200000. Purely a
    function of the judge tally: no combo term.
  - beatoraja and That-Which-Must-Not-Be-Named report EX-SCORE, which is what they display (That-Which-Must-Not-Be-Named retired its own money score in BISTROVER).
  
  `createScoreTracker` takes `{ moneyScore }`, `LR2_MONEY_SCORE_MAX` replaces `_____SCORE_MAX`, and the invented
  combo-bonus helpers are gone. The TUI result block prints the SCORE line only for rulesets that define one, and now
  also prints the empty-POOR count.
- 08e62d0: Judge with the active ruleset's signed, per-context judge windows instead of one symmetric width.
  
  The engine previously reduced every ruleset to a single `{pgreat, great, good, bad}` set of symmetric millisecond
  widths. It now reads the ruleset's four window tables — key vs scratch, note vs long-note end — and both legs of every
  window separately, so:
  
  - beatoraja's asymmetric BAD window is honoured: on a seven-key chart a press 250 ms late is a BAD, while the same
    press 250 ms early cannot reach the note at all and leaves it to miss on its own deadline.
  - Scratch lanes judge on the turntable tables (beatoraja's are 10 ms wider per judge than its key tables).
  - Long-note ends judge on the long-note-end tables, including LR2's GOOD-width release tolerance.
  - Each note's miss deadline comes from its own lane and its own chart time, so a mid-chart `#EXRANKxx` no longer needs
    a separate frozen-window cursor.
  - Mine detonation uses the GOOD window's early and late legs separately.
  
  A press that lands inside no window no longer consumes the note as a POOR — it falls through to the lane keysound and
  the empty-POOR path, which is what every reference player does.
  
  `resolveJudgeWindowsMsForRuleset` and `resolveBeatorajaJudgeRankPercent` are removed from
  `@be-music/player-engine/core/judge-window`; the per-ruleset tables live in the ruleset module, which now also exports
  `classifyRulesetJudge`, `selectJudgeWindowSet`, `judgeWindowLateReachUs`, `judgeWindowEarlyReachUs`, and
  `goodWindowReachUs`.

### Patch Changes

- f24ed8b: Detonate mines the way real LR2 does: a held crossing of the judge line, or a press within PGREAT.
  
  LR2's own changelog (the 080114 mine-implementation entry) gives two detonation conditions — passing
  a mine with the key held, or pressing within the PGREAT (ピカグレ) range — and no later entry revises
  it. The previous implementation followed losak's secondary writeup and used the GOOD window
  (±40-120 ms depending on rank) for both legs. Now the press leg uses the PGREAT window (±8-21 ms)
  and the hold-through leg anchors to the crossing itself, so a held mine can no longer slip through
  undetonated between two frame ticks when the window is narrower than the tick interval.
  `goodWindowReachUs` is renamed to `pgreatWindowReachUs` accordingly.
- b3fa635: Shorten the default POOR / miss BGA display window from 2000 ms to 500 ms, matching real LR2.
  
  LR2 ships `<poorbga>500</poorbga>` in its `config.xml` and its changelog documents 500 ms as the
  miss-BGA default, so the previous 2-second window held the miss layer four times longer than LR2.
  `DEFAULT_POOR_BGA_DISPLAY_SECONDS` is shared by the TUI compositor and the web LR2 scene, so both
  runtimes pick up the corrected timing.
- 41f5efb: Cap every inner judge window at the BAD gate under the That-Which-Must-Not-Be-Named ruleset. Classification walks PGREAT → GREAT → GOOD → BAD in order, so the uncapped GOOD window (116.67 ms) swallowed every press a `judgeWindowMs` debug override below it was meant to reject — a 50 ms override left the effective window at 116.67 ms. LR2 and beatoraja already capped; all three now share one code path.
  
  Resolve each note's miss deadline from the judge rank in force at that note's own time instead of the live window. The LR2 BAD gate is rank-invariant, so this is behaviour-neutral today; it stops a rank change from retroactively moving the deadline of already-passed notes once a ruleset whose BAD width scales with judgerank is wired in.
- 40f1050: Move the LR2 / beatoraja / That-Which-Must-Not-Be-Named ruleset tables out of the play-log simulator into a shared `src/ruleset/` module so the live engine and the simulator can resolve behaviour from one source of truth. The tables now take a neutral `RulesetChartFacts` record instead of reading a `PlaylogChart` directly, and each caller supplies an adapter — `rulesetChartFactsFromPlaylog` for recorded plays. `@be-music/player-engine/playlog` re-exports the ruleset surface unchanged, so this is behaviour-neutral for consumers.
- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/chart-audio-renderer@0.2.4`, `@be-music/chart-parser@0.2.4`

## 0.6.0

### Minor Changes

- ab210cb: Add the `@be-music/player-engine/playlog` subpath: a play-history ("playlog") format that records the resolved chart, the raw key press/release stream, and the play settings as an input replay, plus LR2 / beatoraja / That-Which-Must-Not-Be-Named ruleset simulators (`simulatePlaylog`) that re-derive judgments, EX-SCORE, max combo, money score, and groove gauge from the same recorded inputs.

  New `PlayerOptions.onPlaylogRecorded` / `PlayerOptions.recordPlaylog` enable engine-side recording for both `manualPlay` and `autoPlay` (including ESC-aborted runs), and `PlayerOptions.replayInputs` re-drives a recorded input stream deterministically for replay playback (live lane input is ignored while a replay is active). `PlayerOptions.judgeRuleset` switches the live judge windows between LR2 (default), beatoraja, and That-Which-Must-Not-Be-Named — recorded as `play.judgeRuleset` so replays re-apply the same windows — and the playlog stamps the source chart file's SHA-256 (`chart.sha256`) when the host supplies one. `ScoreTracker` now latches `maxCombo`, `resolveJudgeRankPercent` exposes the chart's initial judgerank percent, and the landmine gauge-damage rule moved to the shared `core/landmine.ts` helper.

### Patch Changes

- Bump the `node-web-audio-api` runtime dependency from `2.0.0` to `2.2.0`.

## 0.5.0

### Minor Changes

- 7bbf052: HARD / EASY / DEATH gauges now follow the LR2 tables (beatoraja GaugeProperty HARD_LR2 / EASY_LR2 / HAZARD_LR2): HARD recovers +0.1/+0.1/+0.05 with damage scaled by the #TOTAL multiplier table and softened ×0.6 under 30%; EASY damages -3.2/-4.8/-1.6 and clears at 80%; DEATH drains -10 on an empty POOR instead of dying and recovers +0.15/+0.06. Survival gauges collapse to 0% (FAILED, no recovery) below 2%, and raw deltas such as mine damage bypass the guts/TOTAL modifiers.
- 811cdfc: Judge windows are now the measured LR2 tables instead of That-Which-Must-Not-Be-Named-baseline linear scaling: #RANK 0/1/2/3 map to ±8/±15/±18/±21ms PGREAT (±24/±30/±40/±60 GREAT, ±40/±60/±100/±120 GOOD), #RANK 4 is treated as NORMAL, the BAD gate is fixed at ±200ms for every rank, and #DEFEXRANK / #EXRANKxx / bmson judge_rank interpolate piecewise-linearly between the rank anchors (lr2oraja JudgeWindowRule.LR2 model) without ever exceeding the BAD gate.
- d0bb321: Mines now follow the LR2 detonation model: a mine explodes while its lane's key is ON and the mine is within the GOOD window of the judge line — covering both presses with a mine in range and holding through a passing mine; a mine passing with the key up is harmless. Explosions only drain the gauge (raw base36 value as the damage percent, matching LR2 / beatoraja, instead of the nanasi value/2 rule) and play #WAV00 — no BAD verdict, no combo break, and mines no longer swallow presses aimed at nearby notes. Mine damage bypasses the HARD guts softening and #TOTAL multiplier; ZZ instantly fails survival gauges.

### Patch Changes

- b9922cf: Honour beatoraja bmson long-note type extensions (`info.ln_type` and per-note `t`: 1 LN / 2 CN / 3 HCN; per-note `t` wins). Charts that specify neither now default to LN (no tail release judgment, matching the LR2-aligned BMS default) instead of always being treated as CN.
- 254e213: Empty POORs (空 POOR) now follow the LR2 trigger condition: a phantom press charges only when a note on the same lane lies within the next 1 second (early side only, fixed window). Presses after a note or on lanes with no upcoming note are harmless keysound presses — previously every phantom press drained the gauge regardless of note proximity.
- ebfdba7: Bump the `node-web-audio-api` runtime dependency from 1.0.9 to 2.0.0 (semver-major). The Node audio sink now runs on the 2.x WebAudio backend with no change to the player's public API.
- ca1012c: Load `node-web-audio-api` through the SEA-aware optional-module loader. In a single executable application the bare-specifier import always fails, which permanently disabled audio playback; the player can now pick the module up from a `node_modules` directory next to the executable (or the working directory) before falling back to silent playback.
- 6ce9173: Missing, undefined, or undecodable `#WAVxx` references are now silent by default, matching LR2 / beatoraja. The synthesized sine fallback tone is opt-in via `PlayerOptions.missingSampleToneSeconds`.
- 7802f98: Fix four spec-compliance deviations found by the BMS spec audit:

  - HARD / DEATH gauges now report FAILED when they bottom out at 0 % (previously `isGrooveGaugeCleared` treated 0 % as cleared).
  - Dynamic `#EXRANKxx` (channel `A0`) values now go through the same `RANK 2 = 100` unit conversion as `#DEFEXRANK`, so `#EXRANK 100` restores exactly the NORMAL judgment width instead of widening it by 4/3.
  - bmson `key_channels[].notes[].damage` is now applied as the mine's gauge damage, taking precedence over the BMS `value / 2` rule.
  - `#SPEEDxx` now holds the first keyframe's value before its beat (Bemuse reference semantics) instead of ramping linearly from 1.0.

- Updated dependencies: `@be-music/chart-parser@0.2.3`, `@be-music/chart-source@0.2.2`, `@be-music/chart-audio-renderer@0.2.3`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.4.3

### Patch Changes

- 9b7f269: Align the manual-play empty-press lane keysound fallback with LR2 / beatoraja.

  - Invisible `3x` / `4x` objects now always update a lane's current keysound during manual play, decoupled from the show-invisible debug overlay, so audio semantics no longer depend on rendering settings.
  - An empty press falls back to the latest same-lane visible/invisible keysound whose early-BAD window has already opened, instead of sounding the next pending note before its judgment window opens.

## 0.4.2

### Patch Changes

- eb92249: Drop the engine's bespoke `delayImmediate` cooperative-yield helper and route the sub-8 ms tail-spin through a dedicated `input-wakeup` primitive instead. The previous `setImmediate` / `queueMicrotask` fallback path kept appending continuations to the microtask queue when no input arrived, which dragged the loop's resident heap upward over a long session (visible as creeping `playback-state` RSS growth during multi-song TUI runs). The new wakeup module suspends on the input signal directly so an idle tail-spin holds no closures.

## 0.4.1

### Patch Changes

- 69f77d1: Two hot-loop optimisations:

  - `core/engine.ts`: hoist `resolveBmsBase(resolvedJson)` and `resolvedJson.resources.wav` out of the autoplay tick into local constants. Both fields are immutable from the autoplay entry point on, but were re-walked dozens of times per second (LN body, every triggered sample, mine resolution).
  - `judging.ts`: `lowerBoundBySeconds` now binary-searches `startIndex` when the caller declares `sortedBySeconds: true` and doesn't supply an explicit `startIndex`. Drops the per-call prefix scan from O(N) to O(log N) once the judge window opens deep into the chart.

- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-audio-renderer@0.2.2`, `@be-music/chart-source@0.2.1`, `@be-music/chart-parser@0.2.2`, `@be-music/chart-model@0.3.1`

## 0.4.0

### Minor Changes

- 06a2db9: Add optional `PlayerOptions.playVariant` (`'5' | '7' | '9' | '10' | '14' | '24'`) so the host can pin the engine's lane mode. BME-format POPN-9 charts can now mount with the correct `f / v / g / b` bindings instead of falling back to 7-key SP.

  The player summary's `gauge` block now exposes the gauge `type` so consumers can label the clear lamp without inferring from the threshold (EASY 60 vs DEATH 0+ε collide). Long-note handling is aligned with upstream beatoraja: silent mid-hold mines, HCN gauge gain, and drain rate.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`, `@be-music/chart-audio-renderer@0.2.1`, `@be-music/chart-parser@0.2.1`

## 0.3.1

### Patch Changes

- b9a5f51: The manual LN-head path now emits `hold-lane-until-beat` for every LN start (mode 1 / 2 / 3), and `finalizeActiveLongNote` fires the matching `release-lane` at every manual LN resolution (early release, mode-1 grace expiry, or end-beat). Hosts that key LN-hold effects off those commands — previously they only arrived on the autoplay path — can now show sustain glow for a held LN and fade it at the tail.

## 0.3.0

### Minor Changes

- 5ea9072: Add `PlayerOptions.preparedChart` so the host can hand the engine a pre-built `PreparedPlaybackChartData`. When provided, `autoPlay` / `manualPlay` use it verbatim and skip the internal prepare pass; hosts that omit the option keep the prior behavior.

  Re-export `preparePlaybackChartData` and the `PreparedPlaybackChartData` type from the package root. `PlayerStateSignals` gains `drainPendingJudgeCombos()` so hosts can fan out per-judge effects for simultaneously-judged notes; the legacy `getJudgeCombo()` latch still returns the most recent state for HUD readout.

## 0.2.0

### Minor Changes

- 632f274: Honour the chart's `#BASE 62` object-ID base when resolving WAV / BMP slot IDs at playback time, so `#WAVaA` and `#WAVAA` map to distinct samples. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

- 632f274: Engine-side gameplay improvements:

  - Landmine notes apply the chart-encoded damage value (default 4) on a manual mine hit and play `#WAV00` as the explosion sample.
  - Empty POORs (空 POOR) fire the LR2-compatible phantom-press verdict when the player presses a lane key with no note in window — drain the gauge without breaking combo or scoring, and trigger the POOR BGA swap window.
  - Opt-in Lanczos resampling for `#STAGEFILE` / `#BANNER` / `#BACKBMP` so high-res chart graphics down-scale cleanly to skin slot sizes.

- 632f274: Split the CLI / TUI frontend out of `@be-music/player-engine` into `@be-music/player-terminal`.

  `@be-music/player-engine` is now a pure playback-engine library: gameplay loop, scoring, lane layout, BGA timeline, signals, and the audio sink. New subpath exports land under `core/` (`bga-timeline`, `lane-layout`, `ui-options`) plus top-level `audio-sink`, `image-resize-algorithm`, `state-signals`, and `utils`. The `bms-player` bin and the Node-only dependencies (`libav.js`, `fast-bmp`, `fast-png`, `jpeg-js`) move to `@be-music/player-terminal`.

- 135f822: Open the engine to host-supplied runtimes so the browser player can share judging, gauging, scoring, and chart-finish semantics with the TUI.

  - `PlayerOptions.createAudioSession` — host-supplied audio backend; defaults to the bundled Node sink when omitted.
  - `PlayerOptions.createInputRuntime` / `createUiRuntime` — host-supplied DOM / runtime adapters.
  - `PlayerInputCommand.pressedAt` — wall-clock-ms timestamp on `lane-input` and `kitty-state` so the engine judges against the physical press time, not its drain time (removes up to ~16 ms of late-bias; `worker_threads`-safe via `performance.timeOrigin + performance.now()`).
  - Event-driven drain (`createInputWakeUp`) cuts the inter-tick sleep short on input arrival.
  - The engine module no longer imports from `node:path` / `node:timers/promises`; `createNodeAudioSink` is loaded lazily only when no `createAudioSession` factory is supplied, so browser bundles can import the engine as-is.

### Patch Changes

- 632f274: Resume cleanly after a `Space` pause that overlaps a `#STOP` segment. Previously the playhead froze for the rest of the stop's duration on resume because the stop-clock baseline wasn't rolled forward across the pause.
- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-audio-renderer@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-audio-renderer@0.1.0`, `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/shared-utils@0.1.0`
