# @be-music/player-engine

## 0.22.1

### Patch Changes

- e7525cd: Under the `beatoraja` ruleset, the judge windows of a chart with `#DEFEXRANK` were slightly wider than in beatoraja when its conversion to a judgerank left a fraction: `#DEFEXRANK 50` on 7 KEY judged at 37.5 instead of 37. The fraction is now dropped, as in beatoraja, and a judgerank that comes to 0 (`#DEFEXRANK 1`) is read as 100.

## 0.22.0

### Minor Changes

- 6423dcc: `definesGauge` is now exported from `@be-music/player-engine/replay`: it tells whether a ruleset has the gauge a play was made on, so an app can explain why the play has no result under that ruleset.
- e883379: Add `describeGauge` to `@be-music/player-engine/ruleset`. It tells whether a gauge, given by the id a play reports or by the player's pick, is a survival gauge, and which gauge of LR2 and of beatoraja it is nearest to. A ruleset's gauge tables name their gauges by the new `GaugeId`, so a gauge has to be described before a ruleset can play it. LR2's clear options now also keep the gauge of a clear on plugout's EXNORMAL and EX EASY.
- a3bdda1: Both players of a two-player play, and a replay that is judged again, now take their judging options from one complete list, so an option added later cannot reach one of them and be missed by another. `classifyReplayAssists` has a rule for every field a replay records about its play, and takes the narrower `AssistPlay` and `AssistChart` types, which name the facts it reads.
- adc2e21: Add the option `flippedMerge` to `applySevenToNine`. A player that opens the replay of a DP-TO-SP merge sets it when the play had DP FLIP move the merged notes onto the 2P side before the conversion.
- c1209ca: `@be-music/player-engine/ruleset` answers three questions the screens each answered for themselves: `gaugePercent` and `gaugeBorderPercent` read a gauge in percent of its maximum, which is 120 on beatoraja's 9 KEY gauges, `poorCountsEmptyPoors` says whether a ruleset's POOR counts its empty POORs, and `reachesFullCombo` whether a combo covers every note.
- 30654a3: Fix LR2 EXTRA MODE and SP TO DP for a BMS chart that has a `#WAVxx` line without a file name: starting the play failed.
  
  The LR2 placement of a NONSTOP course reads LR2's first note from the chart's own events, no longer from its source text. Only the object lines outside control flow such as `#RANDOM` count.
  
  Take charts in the new places of Be-Music JSON.
- ca4af75: Put what stitching a NONSTOP course and resolving `#CONDITIONAL` branches work out in `prepared` on the chart and its events, apart from what the chart file says. Plays, judgments and replays are unchanged.
- 8e7960f: Fix the judge windows of bmson charts under the `plugout` ruleset. It took a `judge_rank` for a `#RANK` of the same number, so a chart with `judge_rank: 100` (NORMAL) was judged as EASY; it now takes the nearest plugout rank of the percentage, as for `#DEFEXRANK`.
  
  The replay of a NONSTOP course that is stitched as a bmson chart from BMS stages without `#TOTAL` records a TOTAL of 100%, the default of bmson charts. The gauges are the same.
  
  Take charts in the new layout of Be-Music JSON, with a unit on `metadata.rank` and `metadata.total`.
- 0ecb0a3: Give a host only the notes in play of a chart with `#CONDITIONAL` blocks. The `notes`, `landmineNotes` and `invisibleNotes` of a UI frame held those of every branch, and each reader had to leave out the ones marked `conditionalHidden`; now they hold those of the branches in play, and are other arrays once a block picks or a seek changes what is in play. `PlayerUIFrameNote` has no `conditionalHidden` any more.
  
  Add `listNotesInPlay`, `isNoteInPlay` and the types `NoteInPlay`, `MineInPlay` and `NotesInPlay` to `@be-music/player-engine/display`, for a host that reads `PreparedPlaybackChartData` itself. A prepared chart marks the notes of the branches a play does not start on from the start, not only once the play runs.
- 740ef11: Keep the options that change the chart in one value on the prepared chart, `PreparedPlaybackChartData.modifiers`. The chart preparation, the engine, the replay recorder and the check of a host's chart each had a list of their own, and they had drifted apart: the engine accepted a chart prepared without the picked `NANASI_ADD` mines, `LEGACY` or `REMOVE` long notes, long-note rate or LR2 mania options, and the replay recorded the first three for a chart that did not have them. The engine now throws a `RangeError` that names the option. A host that passes `preparedChart` can leave these options out.
  
  `modifiers` replaces `scrollModifierApplied`, `scrollSection`, `scrollRate`, `sevenToNinePattern`, `sevenToNineType`, `sevenToNineThresholdBPM`, `lr2ExtraLevel`, `extraNoteDepth`, `extraNoteScratch`, `longNoteModifierApplied`, `longNoteModifierRate`, `longNoteOverrideApplied` and `mineModifierApplied`. `removeSessionMines` takes only the prepared chart, and `ChartLaneArrangementOptions` has no `battleMode` any more.
  
  Add `resolveChartModifiers`, `readRecordedChartModifiers`, `resolvePracticeChartModifiers`, `withoutIdleChartSettings` and the types `ChartModifiers`, `PickedChartModifiers` and `ChartModifierOption` to `@be-music/player-engine/lanes`.
  
  Give the 2P player of LR2's two-player BATTLE the mines of the 1P when the engine prepares the chart itself, as LR2 does where both sides have the same lane option.
- df365cc: A BAD now shows the POOR image, starts bmson `miss` events and shows `#TEXT00`, as a POOR does and as LR2 and beatoraja have it. A hit no longer ends the image and the text early, so `clear-poor-bga` goes out only for a seek; a bmson `miss` event still ends at a hit. Under `beatoraja` an empty POOR that keeps a running combo shows none (`RulesetConfig.poorBGAOnlyWithoutCombo`). The log of a play without a screen has no `state:clear` line for the image any more.
- 269b337: A recorded play can be prepared again whichever of the options that add long notes, mines and notes ran together. LR2's ADD LONGNOTES and ADD MINES beside beatoraja's ADD options, EXTRA NOTE or nanasigroove's ADDMINE, and a scratch that went to the background, failed with "Recorded mine is not on a source timeline" and similar errors. `preparePlaybackChart` and `PlayerOptions` take a new option for it, `recordedObjects`: the recorded play's notes, long notes and mines.
  
  The chart's own mines keep their sound and their `#CONDITIONAL` branch when a replay's mines are placed.
  
  `parseReplay` reads a replay of LN REMOVE or LEGACY NOTE with LR2's ADD LONGNOTES and NOTES DOUBLE, which it refused because the copied long note has `tailRemoved` without `generatedLongNote`. It also reads a generated long note that ends in the microsecond it starts in, which a very fast tempo makes.
  
  A mine and a note less than a microsecond apart now take a press in the same order live as in a re-judged replay, under LR2, DX Mode and plugout rules and with STRICTMINE.
  
  `@be-music/player-engine/lanes` exports `removeSessionMines` and `isDuplicatedBattleMode`.
- 8c783ac: Give each fact of a play one place in a replay ([ADR 0076](https://github.com/nulltask/be-music/blob/devel/docs/adr/0076-replay-one-place.md)). The version of a replay and a course replay is now the semantic version `0.0.0`, and replays recorded before are refused: they said some things twice, and could disagree with themselves.
  
  - `play.rules` names the ruleset, the version of every source's rules and the long-note semantics. `play.end` says how the play ended. Each option has a field of its own (`gauge`, `autoScratch`, `longNotes`, `mines`, `scroll`, `sevenToNine`, `battle`, `extraNotes`, `lr2Extra`, `lr2Mania`), and `play.options` refuses the name of an option that has one. An option that was off is left out.
  - `chart.judgeRank` and `chart.total` hold what the chart wrote, with its unit. Note ids, input numbers, the note count and the counts of changes are gone, because the rest of the file gives them.
  - A NONSTOP course replay holds the one play of its stitched chart instead of that play and a copy of each stage, which takes about half the size.
  - `parseReplay` also refuses the wrong type of a flag, and lanes, names and dates it does not know.
  
  Add `countReplayNotes`, `resolveJudgeRankPercent`, `createReplayRules`, `resolveReplayGaugePick`, `selectReplayOptions`, `resolveReplayNativeResult`, `resolveCourseReplayNativeResult`, `listCoursePlays`, `countCourseStages`, `listCourseStageReplays`, `createNonstopCourseReplay` and `countNonstopStagesReached`. `PlayerOptions.replayEnd` replaces `replayAbortedAtUs`, `replayExitedReversal` and `replayCompletedAtReversal`, and `PlayerOptions.conditionalLamp` is the name of a clear lamp instead of its index.
- 8f48559: `@be-music/player-engine/ruleset` exports `RULESET_REVISIONS`, the revision each judge ruleset writes into its results (`lr2/0` and so on), so a reader of stored results can tell those of the current rules from earlier ones.
- ba96934: `verifyReplayChart` compares a NONSTOP play too when it is given the rebuilt stitched chart as its third argument, `StitchedChart`. The document of a stitched chart leaves a note some milliseconds of play, so the judged notes must also be at the exact times of the rebuilt chart. The mines and the potions of KaleidBeat are compared too.
  
  It refused plays that were genuine:
  
  - A play of a chart with two `#EXRANK` values so close that the play document holds them as one, such as 80 and 80.00001.
  - A play of a chart with a `5x` / `6x` long note, or with overlapping notes, on a FREE ZONE column.
  
  It accepted edits that raise a result:
  
  - A mine turned into a potion, or a potion that refills more than the chart's.
  - A missed note marked as the inner note of a FREE ZONE the chart does not have, which took it out of the note count.
  - A note of a FREE ZONE column recorded as a scored one.
  - Another judge rank or TOTAL on a chart with a negative BPM or STOP. The rest of such a chart is still not compared.
  
  Re-judging ignores `undecided` on the presses of a chart without `#CONDITIONAL` blocks, where it took empty POORs away.
- ff7f777: List each stage's `#VIDEOFILE` or `#MOVIE` in `NonstopStitchStage.videoFile` of a stitched NONSTOP course, with its path passed through `assetPath` as a BMP's is.
- 50c9a44: Every version a replay names is now 0, and `parseReplay` and `parseCourseReplay` refuse a replay that names another version or lacks one. **Replays recorded with earlier releases can no longer be played or judged again.** The rules that judged them as they were played are gone: the conversion of long notes, the rules of beatoraja 0.8.9, the NONSTOP stitching rules 1 to 9 and the earlier option programs.
  
  Earlier spellings of option values, such as `lr2:RANDOM` and `dx:S-RANDOM`, are no longer read.
  
  Removed exports: `canonicalOptionValue`, `migrateOptionValue`, `NONSTOP_STITCH_VERSIONS`, `CURRENT_BEATORAJA_RULES`, `hasBeatorajaRulesSince`, `resolveReplayBeatorajaRules`, `hasNativeLongNotes`, `hasLegacyLongNoteStructure`, `hasLegacyCourseLongNoteStructure`, `legacyLongNoteMode` and `withJudgedLongNotes`. `BEATORAJA_RULES` is now the one release, `0.9.0`, instead of a list.

### Patch Changes

- 2b241a2: The active-audio diagnostics of an AUTO play no longer count invisible notes or sounds past a negative-BPM reversal, and count two sounds of one `.bmd` slot whose gates last different times as two.
- adc2e21: Open a replay of a play with added long notes and EXTRA NOTE where a very fast tempo puts one of the EXTRA NOTE notes in the microsecond of an added long note. Playback refused it with "Recorded long-note addition tail is not the next source timeline", as the number recorded for the long note counted the other note too.
- adc2e21: Open a replay of a BMD play with both a long-note ADD modifier and LR2's ADD LONGNOTES where several `#CONDITIONAL` blocks together decide a note. Playback could refuse it with "no recorded long note", as it gave a long note that LR2 had made of one version of the note to another version.
- adc2e21: Leave a note a tap when ADD LN, ADD CN, ADD HCN or ADD ALL would end its long note no later than it starts, which a `#STOP` that takes time back can cause. Such a note was judged as a tap and drawn as a long note, and its replay drew a tap.
- adc2e21: Number the notes that share a lane and a time in a replay (`alternate`) also when an option made only some of them long notes, and make the same ones long on playback. A very fast tempo puts several notes of a lane in one microsecond, and the replay did not tell which of them the option had chosen. The chart verification goes by the numbers too: it could take such a play for one of another chart once a lane option had parted the notes.
- adc2e21: Make every branch's version of a note a long note under ADD LN, CN, HCN and ALL. On a chart whose `#CONDITIONAL` branches change the tempo, a note after the block has one version for each tempo. Only the last was converted, so a play that stayed on the default branch met a tap, and its tail was placed on the clock of the default chart, which could put it before the head and made watching the replay show a tap.
  
  A replay is also opened when the notes it made long share a lane and a microsecond, as at an extremely high BPM. It was refused with "Invalid recorded long-note addition placement".
- adc2e21: Record the beat of a mine that a mine option added (`ReplayNote.beat`) when a very fast tempo puts several rows of the chart in its microsecond. The replay did not tell which row the mine was on, so with EXTRA NOTE, which fills the cells the mines leave open, the replay could fail to open.
- adc2e21: Number the notes of a replay that share a source lane, a time and a `#CONDITIONAL` tag (`conditional.alternate`). Only several blocks together decide which of them is played, so nothing in the replay told them apart once a lane option had put them on different lanes.
- cd6adb9: Playing back a replay with ANY KEY on a chart with nine lanes, under beatoraja's judgment, could judge a long note otherwise than judging the replay again. There a long note let go too early waits 200 ms for the lane to be pressed again before it is judged. A key that went down again without its release having arrived held the lane of its last press for a moment, and picked up such a long note there, although the new press went to another lane. The long note now stays let go.
- 2b2bf4c: A play of a BMD chart is no longer marked as assisted, and its score no longer goes unsaved, for what an option did only to a `#CONDITIONAL` branch the play did not take. Mine REMOVE, EXTRA NOTE, the long-note modifiers and the Long Note Override counted what they changed over every branch, so a chart with one mine or long note in a branch nobody entered capped the lamp or kept the record out. They now count the notes and mines of the branches taken, and a replay records `mines.removed` and `extraNotes.changed` the same way.
- adc2e21: Play another source's gauge alone when gauge auto-shift has no place for it. With BEST CLEAR or SELECT TO UNDER, a pick such as `plugout:EX-EASY` or `lr2:P-ATTACK` under another ruleset could end on a gauge of the judge ruleset, which the result named as one of the pick's source. The gauge graphs of the result drew that source's gauges and did not match. A replay of such a play now ends on the picked gauge.
- adc2e21: Re-judge a long note as the tap it was played as when a `#CONDITIONAL` branch takes its end back to its start. The replay held it as a long note, so re-judging could give another judgment, such as no late BAD under LR2. The replay now marks such a note with a `playedEndTimeUs` equal to its `timeUs`.
- adc2e21: Re-judge a play of a chart with `#CONDITIONAL` blocks as it was played. A key pressed shortly before a block, or between two of them, could get another judgment, empty POOR or mine than in the play, as the replay held the notes only as the play left them. It now records what each block did to them (`changes` and `deciding` on a note, `parent` and `earlierTimes` on a block), and re-judging runs the blocks one by one.
- 9ad4f16: Judging a replay of a chart with `#CONDITIONAL` blocks again under the ruleset it was played with gives the score of the live play in more cases:
  
  - When a block changes a note that its own branches do not hold: one of another block at the same place on the lane, or a long note whose objects the block pairs up differently. A press shortly before such a block was judged at once, as if the note were missing. It now waits for the block and is judged at the time of the press, as on the chart written without blocks.
  - With ANY KEY, when a press shortly before a block waited for a note or mine of the lane it was heading for. Every press that waits now gets its lane once the block has picked its branch.
  - When a press just before a block found no note, under the rulesets that look at the next note only, such as LR2. Re-judging counted the notes that came in at the block, and charged an empty POOR that the play had not.
  - When LR2's ADD MINES put a mine at the place of one that a block leaves out. The block took the added mine away too.
  - When LR2's EXTRA MODE made a long-note object a tap. A later block took the note away after a press had judged it, because it looked like the object of another branch.
  - When a press that waited for a block was near a mine that had already gone off. The play set the mine off again.
  - When a block came after a long note had been held to its tail, or put a tail at the head of a note. The replay gave the long note an end that the play had not judged it at.
  - When a long note ended, or was let go, between two presses that waited for the same block. It was still held at the second press, so an ANY KEY press went to another lane.
  
  A long note first pressed after its tail also settles with that press now when a replay is played back, on every chart. It settled at the next judgment, which could change the max combo.
- adc2e21: Re-judge a replay played on `DEATH-CORRECTED` under beatoraja and plugout rules. A play under those rules reads that gauge as their `DEATH`, but re-judging refused the replay as `not-simulated`, also under the ruleset it was played with.
- bf43f4a: Re-judge a press shortly before a `#CONDITIONAL` block as it was played where the branches differ in tempo. A press that hit the `#DEFAULT` version of a note keeps the branch's version out of the play, but the replay told the two apart by their times, so re-judging had both and counted a note too many. It now records the time of the `#DEFAULT` one (`defaultTimeUs` on a note of `chart.arrangedNotes`).
- adc2e21: Mark the copies NOTES DOUBLE makes in a replay (`ReplayNote.doubled`). Under DBLCOPY a copy could share its source lane and its time with a note COPY had moved to another lane, and playback could not tell the two apart.
- adc2e21: Keep a `#CONDITIONAL` branch's note out of play when a press judged the `#DEFAULT` note in its place ahead of the block and LR2's EXTRA MODE had made that note a tap. The branch's note came into play as well and drew a POOR that the replay did not have.
- adc2e21: Play back a replay of EXTRA NOTE where a very fast tempo puts a note of another row in the microsecond a long note ends in. Playback took the recorded note for one that EXTRA NOTE had added on that lane and refused the replay with "no recorded normal note at …".
- 1c994f8: A judged FREE ZONE keeps what was hit in it when AUTO takes the lanes of a play and hands them back inside the zone. The zone used to start over at the hand-back: with every note hit it was judged GREAT, and with no press after the hand-back it was missed. Under plugout, a press with nothing to judge now sounds the last note played on its lane after a hand-back, and no longer the lane's first note or an earlier hidden one.
- 233ec94: Draw the FREE ZONEs nobody judges (`17` and `27`) of the `#CONDITIONAL` branch a BMD play takes. The lanes went on showing those of the `#DEFAULT` branch and never showed those of the branch taken, because only the notes a play judges were switched with the branches.
- adc2e21: Give each of `resolveReplayGaugeHistories`'s histories its `final` gauge. A mine after the last judgment, or notes left behind an LR2 negative-BPM reversal, change the gauge without a judgment, so the last sample could show a gauge the play did not end on.
- adc2e21: Stop the gauge ticks of HCNs and HLNs at a negative-BPM reversal. A live play and its playback went on gaining or draining the gauge past the reversal, up to a full or an empty gauge, while re-judging the replay stopped there, as misses and mines do.
- adc2e21: Judge every key event on the whole microsecond its replay records. A press was judged at the finer time of its key event, so one within half a microsecond of the edge of a judgment window could be a GOOD in the play and a BAD in its replay.
- adc2e21: Judge an input on the very microsecond of an edge alike in the play and from its replay. The play compared times in fractional seconds and the replay in whole microseconds, so re-judging a replay could give another result for a press on the edge of a window, for a note whose window ends at an LR2 negative-BPM reversal, and for a long note let go at its tail, whose lane was then not yet free for the next press.
- adc2e21: Keep a replay's judgment timeline in time order. Past an LR2 negative-BPM reversal each judgment carried its mirrored time, and a very short long note pressed after its tail the time of the tail, so a later judgment could stand before an earlier one and a ghost showed the wrong combo, EX-SCORE and gauge. `atUs` now follows the running clock.
  
  A run whose survival gauge emptied past a reversal is also judged under other rulesets up to that point; the presses between the mirrored time and it were left out.
- 2acba03: Stop a press that judges nothing from playing the keysound of a note only an untaken `#CONDITIONAL` branch has, under the plugout ruleset. The lane found its first note, and the note after a long note let go, among the notes of every branch.
- 66df737: A mine that LR2's ADD MINES adds to a bmson chart now takes 4% of the gauge, as it does on a BMS chart. It took nothing, because a bmson chart's mine states its damage apart from its value and the added mine stated none. The chart's own mines keep their `damage`, 0 when it is left out.
  
  `recordedObjects.mines` takes the `damage` and `silent` of each recorded mine. The mines that ADD MINES puts back into a recorded play deal the damage they were recorded with.
- adc2e21: Do not set off a mine that was still behind a note when an LR2 chart reversed. When a press past the reversal judged the note and the lane was held, the end of the play went back to the mine and counted a POOR for it, which re-judging the replay did not.
- adc2e21: Open a replay played with the scroll modifier REMOVE, an ADD mine modifier and EXTRA NOTE on a chart with a very fast tempo. Playback refused it with "no recorded normal note at …": REMOVE takes the beats from the times, so the rows of one microsecond were next to nothing apart in beats too, and the replay did not tell which row each mine was on.
- adc2e21: Keep a `#DEFAULT` note that drew a BAD just before its `#CONDITIONAL` block when the block takes another branch, on 9 KEY under beatoraja too. A BAD leaves its note on the lane there, so the note left with its branch, and re-judging the replay found no note at the press and counted an empty POOR in place of the BAD.
- 1689822: Keep the end sound of a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` note an end sound in a NONSTOP course. It sounded at the note's end even when the note was let go early or never pressed. Where the same sound had come up earlier in the stage it took the place of the long note, which was then not judged, and at an end off the grid of the course it was judged as a note beside it.
  
  The stitched chart of such a course changes, so its number of notes can too.
- 8c7f7a3: Refuse to stitch a NONSTOP course that would last for days. A chart with a tempo of 0 or a measure of extreme length, which only a hand-made JSON chart can have, kept `prepareNonstopCourse` running without end; it now throws a `RangeError`.
- 2e6144e: Apply LN MODE to a NONSTOP course stage by stage. The stitched chart now says which long notes have a mode of their chart or of the course's `ln` / `cn` / `hcn` constraint, and `applyUndefinedLongNoteMode` changes only the others. Until now a course stitched as BMS had its named LNs turned into CNs or HCNs, and one stitched as bmson kept as LNs the notes its stages left open.
  
  `verifyReplayChart` holds the long-note modes of a NONSTOP play to the stitched chart: a named mode is the only one, and the notes no stage names a mode for are all played in one. It does so for a course with a negative BPM or STOP too.
  
  `verifyReplayChart` no longer calls a play of a chart without a single object a mismatch.
- adc2e21: Record a NONSTOP course that LR2 leaves at 2 % without a full combo as not cleared. Its lamp was already FAILED, but the result recorded with the replay had the gauge as cleared and could hold a trophy, while re-judging the replay had it as failed: the recorded result was read by course rules other than those of the ruleset it was played under.
- adc2e21: Count a charge note once when a `#CONDITIONAL` block takes its tail back to its head. The play judged it as a tap but still expected two judgments, so hitting every note did not make a full combo, and re-judging the replay reached another note count.
- adc2e21: Judge the objects around a `#STOP` without a positive length in the order of their times, as LR2 does. Such a STOP takes back 1/192 of a measure, so a note after it can come before one at it. The engine walked the notes in chart order and missed a mine waiting behind the first of them, while the replay judged again set it off.
- adc2e21: Number the notes that share a source lane and a time (`alternate`) in a replay, once a lane option put them on different lanes. LR2's EXTRA MODE and a very fast tempo bring them about, and nothing else in the replay told which of them went to which lane.
- 101bd62: Take the background sounds of a play from `listAutoPlaySounds`, the list previews and offline renders use, and decide in one place whether a negative-BPM reversal or a `#CONDITIONAL` branch leaves a sound out, for playback, seeks and volume changes alike. Plays sound as before.
  
  Remove `emptyPoorCountsInPoorDisplay` from the ruleset tables. Nothing read it; `poorCountsEmptyPoors` tells whether a ruleset's POOR counts its empty POORs.
- adc2e21: Judge a replay again with the judge that judged the play. Re-judging was a second implementation of every judgment rule, and in rare combinations of rules it gave another score, gauge or lamp than the play. There is one implementation now, so a rule reaches a play and its replay together. The functions that re-judge a replay are the same as before.
- adc2e21: Tick the gauge of Hell Charge notes that lie inside one another on a lane at their own instants, as on two lanes. A lane option such as LR2's CONVERGE can stack them so. The outer note's ticks waited for the inner note to end and then came all at once, so the play and its replay could end on different gauges where the damage depends on the gauge.
- adc2e21: Under plugout, a Charge or Hell Charge note whose tail lies just before an LR2 negative-BPM reversal was a missed POOR when the key was held on and let go long after the reversal, while re-judging the replay gave a BAD. The release is early on the clock that runs back from the reversal, and plugout judges an early release a BAD, so the play gives one too now.
- a09cfbd: PRACTICE of a chart with FREE ZONE notes or `#CONDITIONAL` blocks no longer runs on a TOTAL that is too low. The ASSIST EASY, EASY and NORMAL gauges scale the chart's TOTAL by the notes left in the range, and the whole chart's count they scale against held notes nobody judges (FREE ZONE, the taps inside a judged zone) and those of every branch, so a range that would have cleared could fail. Both counts now come from one function. Without an `END TIME`, PRACTICE of a chart with `#CONDITIONAL` blocks also ends where the branches taken end instead of waiting for the longest one.
  
  Under plugout rules PRACTICE also reads the TOTAL it should. A beatoraja gauge scaled it against a count that still held the notes AUTO SCRATCH plays, so a chart with many of them recovered too little. A chart without `#TOTAL`, and a bmson chart, took the TOTAL of a chart as short as the range instead of its own.
- adc2e21: Play a replay of BATTLE-AS or D-BATTLE back with the sounds of the play when an option had put long notes or mines at random on the scratch, which these modes play in the background. The replay had none of them: EXTRA NOTE could sound a key differently from the play, and the `#WAV00` sounds of LR2's mines were missing. A replay now records them in `chart.backgroundNotes`.
- adc2e21: Judge a late press that is a GOOD but outside the BAD window when a replay is re-judged. HELLJUDGE narrows BAD more than GOOD, so with a wide `#DEFEXRANK` under LR2 a GOOD can lie past the BAD window: the play scored it, and re-judging the replay gave a missed POOR.
- 0e1c7bf: Judging a replay again under the ruleset it was played with gives the EX score of the live play in two more cases:
  
  - With LR2's EXTRA MODE, which can put two notes on one lane at one time, when ADD LONGNOTES or an ADD long-note modifier made the second of them a long note. The replay listed the long note first, although the play had judged the tap first. A replay now lists the two in the order the play judged them in.
  - On a chart with `#CONDITIONAL` blocks whose notes are timed again as the play takes its branches, when an option had put the end of a long note or a mine where its beat does not tell its time: LR2's ADD LONGNOTES and ADD MINES during a STOP, and these two and nanasigroove's ADDMINE with Scroll REMOVE. The play moved the object, while the replay kept it where the option had put it. It now stays there in the play too.
- adc2e21: Judging a replay again under the ruleset it was played with gives the score of the live play in three more cases:
  
  - Under plugout rules, when a scratch was pressed after the tail of a very short CN or HCN. The live play judged the tail BAD, because it did not yet count the key as held; it now gives the tail PGREAT, as playing the replay back and judging it again do.
  - When a CN or HCN ends in the microsecond it starts in, which a very fast tempo makes. Judging the replay again gave it one judgment instead of two.
  - On a chart with an LR2 negative-BPM reversal, when a mine was still behind a note at the reversal and the note was judged after it. Either the play or the re-judged replay could set the mine off. It now stays frozen like the mines past the reversal.
- adc2e21: Under beatoraja's 9 KEY rules, pick a long note up again when its key goes back down exactly 200 ms after a release. A rounding error could make the play judge that press too late, for a BAD, while re-judging the replay kept the note.
- adc2e21: Miss the tail of a CN or HCN whose late window closes while an early release waits out beatoraja's 200 ms margin on PMS keys. Under HELLJUDGE, which narrows the windows and not the margin, a tail let go 20 to 70 ms early could score a `BAD`, and re-judging the replay gave a `POOR`. beatoraja gives the `POOR`.
- 936a89b: Refuse a replay or a course replay that holds a field this version does not know, instead of dropping the field and replaying or re-judging the play without it. The `ReplayParseError` names the field by its path, such as `play.customJudgment: unknown field`. Names in `play.options` and `play.optionChanges[].values` stay open.
- 12f20b4: Record the replay of a BMD play without the judged FREE ZONEs (`SF` to `SI`) of the `#CONDITIONAL` branches it did not take. Such a zone could stay in the replay, after a branch that changes the tempo or where a press ahead of the block had taken a tap at the zone's start. The replay then gave one more POOR when it was judged again, and the chart verification refused it. A zone is drawn as one note and judged as another, and the recorder read the state of the one that does not keep it. It now gets the two together.
- adc2e21: Re-judging an LR2 play gave another empty POOR or mine count than the play when a `#CONDITIONAL` branch brought a negative BPM, took one away or moved it, and a key was pressed near a mine just before the block. An LN let go early there under beatoraja could also get another judgment. The replay kept only the reversal after the last block, and re-judging used it for every input. A block that changes the reversal now records the one before it (`previousReversal`), and an input before the block is judged by that one.
- 2271e8f: End an LR2 play of a chart with `#CONDITIONAL` blocks at its negative BPM when nothing is left to sound in the branches it took. A sound in a branch the play had not taken counted as part of the song, so the play went on past the reversal until it was left. A prepared chart now names the objects of every branch (`everyBranch`) apart from the chart of the `#DEFAULT` branches (`defaultChart`), and its `resolvedChart` no longer lists objects.
- adc2e21: Play back a replay that records no reversal activation as it is judged again, on a chart whose `#CONDITIONAL` blocks come with a negative BPM. Playback judged the presses past the reversal on the running clock instead of the mirrored one, so an empty POOR there was lost.
- adc2e21: Read the replay of a SOFTLANDING or scroll ADD play whose chart has a `#STOP` that takes time back. Such a STOP (zero, negative or undefined) can put a drawn speed at an earlier time than the one before it, and the reader refused the replay the play had just recorded with "expected points in time order".
- adc2e21: Judge the notes of a 7 to 9 play in time order after a `#STOP` that takes time back. The conversion put the judge's list back in chart order, so a press could go to a later note, and re-judging the replay, which goes by time, reached another result.
- adc2e21: Play a very short charge note that ends at a STOP as a tap in a NONSTOP course. At a very fast tempo both of its ends landed on the STOP's position of the stitched chart, so the note had to be held for the whole STOP, and the check of the course's replay refused it as one of another chart.
- adc2e21: Play back a replay of LR2's SOFTLANDING on a chart that opens with a SCROLL of 0. Every speed the option draws there is 0, which the reader took for a damaged record: the replay stopped with "Invalid recorded SOFTLANDING placement".
- adc2e21: End a long note held into a `#CONDITIONAL` block at the block when the branch taken has its end before the block. The play judged it there, but the replay recorded the earlier end, so re-judging judged the note too soon and could reach another max combo or gauge.
- adc2e21: Re-judging a 9 KEY BMD play under beatoraja could count a `GOOD` for a long-note release that the play counted as a `POOR`, when a `#CONDITIONAL` block moved the end of the note shortly after the release. The release waited out beatoraja's margin, and the replay recorded only the moved end. The note now keeps the end it was let go before, as it already did for a release that waits for the end.
- 6d2497c: Judge the taps that follow a FREE ZONE which was over before a `#CONDITIONAL` block. When the branch taken had a later end for that zone, the taps up to it became inner notes of a zone already judged: the lane showed them, but no press judged them and AUTO left them out of the count.
- b3e9a7a: Judge a scratch tap with the FREE ZONE (`SF` to `SI`) it is in when two `#CONDITIONAL` blocks of a BMD chart decide the zone together, or one has the zone and the other the tap. The tap could stay with a zone the play had left out or be in none, which gave an extra POOR, a PGREAT in place of a GREAT, or an extra PGREAT under AUTO. The play now gives the taps to the zones in play after every choice. A zone that starts where a press ahead of its block judged a tap also stays out in more charts, instead of adding a judgment.
- adc2e21: Stop a two-player replay's 2P side where its gauge emptied when the 1P side played on. The 1P player on a That-Which-Must-Not-Be-Named gauge, which plays on when empty, and the 2P player on a survival gauge left `play.endOnFailure` out of the replay, so watching it or judging it again went on judging the 2P side. The replay now records it when either player's gauge ends their judging.
  
  A player whose empty gauge ends nothing is also judged to the end under other rulesets, instead of only up to where it emptied.
- adc2e21: Judge a lane as held only from a press, which the replay records. A mine could go off in the play and not in its replay: when a key went down during a pause, when a terminal repeated a key held since before the chart, and when a terminal sent the key's state ahead of a press that came just after the mine. A long note let go during a pause no longer comes back when the key goes down again in it.
- b62bfc2: Refuse a replay of a chart with `#CONDITIONAL` blocks that is judged on other notes than it lists. `verifyReplayChart` compared the notes of `chart.notes` with the chart, but re-judging starts from `chart.arrangedNotes` and what each block did to them, so an edited replay could list every note and be judged on fewer. It now also judges the replay once as it was played and reports a `notes` mismatch when the notes in play at the end are not those of `chart.notes`. It takes the whole replay for this, no longer only its `chart` and `play`.
- adc2e21: Verify a genuine play of a chart whose very fast tempo puts several `#EXRANK` changes in one microsecond. `verifyReplayChart` matched the changes one by one and reported a `judge-rank` mismatch; it now compares the rank in force after each instant.
- adc2e21: Stop `verifyReplayChart` from calling genuine plays a chart mismatch. Three kinds were: a play that removed the mines of a chart with `#CONDITIONAL` branches or those LR2's ADD MINES had added, a play of a branch with an object a long note played before the block could have ended at, and a two-player play of a chart for one player, which is now left `unchecked` (`assisted`) like the other options that build another chart.
- 75dab4c: `verifyReplayChart` refuses a replay that names bmson for a chart of another format, or another format for a bmson chart (`source-format`). The rulesets choose the judgment windows by the format, so such a replay was judged with windows its chart does not have. The format is compared for every play, also for one that is not compared further, such as a play with an EXTRA NOTE.
- 39360b5: Judge a FREE ZONE (`SF` to `SI`) as one zone when its start and its end are in the `#WHEN` branches of two `#CONDITIONAL` blocks of a BMD chart. With both branches taken, it was judged as two zones of a beat each: an extra POOR for a player who held to the zone, and an extra PGREAT under AUTO. The play now settles the blocks together, as it does for a long note with its ends in two blocks.
- 78c12ad: Stop giving a POOR for a pressed FREE ZONE (`SF` to `SI`) in a `#WHEN` branch of a BMD chart. The judge had passed the zone while its branch was out of play, and did not go back when the block took the branch. A zone without a tap in it was a POOR whatever was pressed, and a press inside it could be an empty POOR or a BAD on a tap nearby. The judge now goes back to the zones a block brings into play.
- fa0028d: Take a FREE ZONE (`SF` to `SI`) of a BMD chart out of play when the `#CONDITIONAL` branches with its start or its end are not taken. A zone with its ends in the `#DEFAULT` branches of two blocks stayed in play when only one of them, or neither, took that branch. That gave an extra POOR, an extra PGREAT under AUTO and a play that ended late, and the chart verification refused the replay. A zone that starts before a block now also ends where the branch taken puts its end, and a tap outside the blocks belongs to the zone of the branch taken instead of the one it was in before.
- 2285f29: Draw the judged FREE ZONEs (`SF` to `SI`) of the `#CONDITIONAL` branch a BMD play takes, and sound them under a press that judges nothing. The lanes went on showing the zones of the `#DEFAULT` branch, and such a press played their sounds. `listNotesInPlay` now takes the chart's `scorableNotes` too, which tell whether a zone is in play.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/shared-utils@0.10.0`

## 0.21.0

### Minor Changes

- 829f7d5: Add the `{ kind: 'auto-play', enabled }` input command: a host hands the lanes of a running manual play to AUTO, or back to the player, without a seek. The audio, the clock, the score, the gauge and the combo go on, AUTO finishes the long notes in flight, and the play records no replay. A seek waiting for the same tick applies after the hand-over, so a play AUTO starts partway counts the notes before the second sought. A replay, an AUTO play and a two-player play ignore it.
- a4f32be: Follow beatoraja 0.9.0 instead of 0.8.9 where the two differ. A replay names the beatoraja release whose rules it was played by (`play.beatorajaRules`). An older replay names none, is judged by the rules of 0.8.9 and keeps its result.
  
  - The EX-HARD gauge on 5 and 10 keys loses the same amount on every chart. It lost more on a chart with a low TOTAL or only a few notes.
  - An LN let go early under the beatoraja rules is judged when its tail passes, and pressing the lane again before then resumes it with the judgment of its head. The release settled it at once. It still does when the chart has another note inside the LN or at its tail, a case beatoraja has no rule for.
  - BATTLE AS counts as ASSIST. It was LIGHT ASSIST.
  - The automatic judge timing adds a 30th of each hit's offset, and every whole millisecond moves the timing at once, within ±500 ms. Offsets under 15 ms never moved it.
  - PRACTICE's LR2 HARD and EX-HARD gauges lose more on a chart of fewer than 1,000 notes. The note count hardly ever counted.
  - S-RANDOM PLAYABLE plays a chart whose chords come too fast for its jack threshold: such a chord goes into one of the playable shapes with its jacks. The chart did not start.
  
  `PlayerPlaySettings.beatorajaRules` plays a chart by the rules of a named beatoraja release, and `resolveReplayBeatorajaRules` reads the release a replay was played by. A host that plays a replay back passes one to the other. `adjustBeatorajaJudgeTiming` now takes the correction left over from the hits before as its second argument, from the new `createBeatorajaJudgeTimingCorrection`.
- f41b07d: A best record keeps more of what was played: the judgment counts, early and late, and the displayed score of the play with the best EX score, the clears and the fails, the date of the last play, and the options the chart was played with as LR2 keeps them (`resolveLR2ClearOptions`). A record from before keeps what it has.
  
  - `PlayerTotals` and `addPlayToTotals` add up every play of a player: plays, clears, fails, judgments, the combo carried from play to play (`resolvePlayComboRuns`) and the time played.
  - `resolveGaugeBorders` on `/ruleset` gives the maximum and the clear border of every gauge of a mode under a ruleset.
- 5147e17: Play KaleidBeat `.bmd` charts:
  
  - `PlayerOptions.soundFontPath` names the SoundFont an audio session synthesizes the chart with when the chart names none.
  - A `.bmd` chart's mines deal the damage read in base 62, in play and in the replay.
  - A replay marks such a chart with `chart.bmd: true`, so that a display can tell its scores apart. The replay of a BMD stage cut out of a NONSTOP play has the mark too.
- e2afdd4: Play KaleidBeat's `#CONDITIONAL` branches. Each block is evaluated at its chart position, in the order of the positions, from the values of the play, and the play then sounds and is judged as the same chart written without the blocks, with only the lines of the branches taken. A block without a `#DEFAULT` takes no branch when none of its conditions holds. A nested block is evaluated only on the branch taken, and closes when its parent takes another one. The note count, TOTAL and the maximum score are those of the chart with its `#DEFAULT` branches; plugout's AUTO SCRATCH leaves only the scratch notes of those branches out of the count.
  
  How a host plays such a chart:
  
  - `resolvePlayChart(source, { conditionalBranches: true })` returns the chart with every branch as `conditionalChart`, which `PlayerOptions.conditionalChart` and `preparePlaybackChart` take. Without it a play has the `#DEFAULT` branches only.
  - `PlayerOptions.conditionalLamp` supplies `LAMP`. `RATE` is the score rate the result shows.
  - A frame note carries `conditionalHidden` for a note of a branch the play is not taking. `resolveConditionalBranches` (`@be-music/player-engine/display`) gives the branch in play of each block, and `PreparedPlaybackChartData.onConditionalTimeline` passes the branches with the new timeline, those of the 2P player as a third argument.
  - `chartCompatibility: 'kaleidbeat-1.0.4'` on `resolvePlayChart` follows KaleidBeat's keyboard declarations, branch timing restrictions and treatment of nested blocks; `chartPath` tells it the layout. Channel 26 then stays on the second side unless `#PLAYER 3` and the lane arrangement make it a pedal. Default chart handling does not change.
  
  What a branch changes:
  
  - Notes, mines, invisible objects and background sounds, and the notes outside the block that share a place with them. A long note begun outside a block ends where the branch taken has its end, or at the block when that branch has none.
  - BPM, STOP, SCROLL and SPEED objects and measure lengths, with the time of all that follows, up to the next change in play. A negative STOP lasts as long as LR2's unset slot. Of several changes at one place, the later line of the file counts. A BPM, STOP or SCROLL object that a branch places before its block cannot depend on the choice: that of `#DEFAULT` holds in every branch.
  - LR2's negative-BPM reversal, which a branch can bring in or take away, and scroll REMOVE, ADD and SOFTLANDING.
  - The volume (`97` / `98`), `#EXRANKxx` (`A0`), the text (`99`), the key-bound BGA (`A5`, `#SWBGA`), the CHANGEOPTION cues, and the duration and the end of the play.
  
  A seek, a start partway, a PRACTICE range and its loop, and AUTO taking over a manual play follow the branches in play in the same way, their sounds included. PRACTICE keeps the selected notes and moves the range with the music.
  
  How presses and results count:
  
  - A press shortly before a block sounds at once and waits for the branch, then is judged at its own time against the notes of that branch, after the judgments made meanwhile on other lanes. So does a press that the block decides the ANY KEY lane, a mine or a potion for, and one inside a FREE ZONE. An empty POOR does not wait: it is charged at the press, against the notes on the lane then.
  - A play is a full combo when every note it judged is GOOD or better. The BP and the clear of an LR2 course count the notes left unjudged in the branches taken. LR2's money score stops at 200000. The summary and the replay results carry `fullCombo` and `playedNoteCount` for such a chart, and `isFullCombo` and `resolveCourseClearLamp` follow the verdict when it is present.
  - In a two-player play each player takes the branches by their own values. What the players share follows the 1P player's branches: the background sounds, the clock, the volume and the `#EXRANKxx` changes.
  - LR2's S-RANDOM, SCATTER and CONVERGE let notes that no play shows together share a lane when the notes of every branch do not fit side by side.
  
  Replays:
  
  - A replay records each block with the branch it took (`chart.conditionalBlocks`, `secondPlayer` for the 2P player's), the notes with the block they belong to (`conditional`, `conditional.clock` for one that the 1P player's tempo moved), the `LAMP` the play started with (`chart.conditionalLamp`), the end a note was played to (`playedEndTimeUs`), what a press near a block had ahead of it (`ReplayInputEvent.undecided`, `ReplayNote.movedAtUs`), and the notes as the play laid them out when a branch moved, replaced or left out any (`chart.arrangedNotes`). It also records the effective reversal, `#EXRANKxx` changes and CHANGEOPTION cues. Re-judging follows them and gives the result of the play.
  - `PlayerOptions.conditionalSelections` and `conditionalSelections2P` play a replay back on its branches.
  - `isReplayNotePlayed` and `isReplayDefaultNote` tell which notes a replay played, `resolveReplayNotesEndUs` when the last of them ends, `resolveReplayConditionalBranch` the branch a block took for the player of a lane, and `resolveReplayArrangedNotes` where the play had its notes.
  - Parsing rejects a note tagged with a block that the replay does not have.
  
  A BGA change no longer flashes the previous image when the frame clock rounds to just below the cue (`pickActiveBGACue`).
- 7b21dcb: Adds `findCourseReplayNotSimulatedReason` to `@be-music/player-engine/replay`: why a course replay cannot be judged under a ruleset, and the stage that says so, without judging it. `rejudgeCourseReplay` answers by the same rule.
- 071bc57: Rename the ruleset that follows That-Which-Must-Not-Be-Named to DX Mode. Its id is `dx`, its revision `dx/0` and its option values `dx:BATTLE`. Exports that carried the earlier id carry `DX` instead: `resolveDXGauge`, `resolveDXGaugeUnit`, `resolveDXRankIndexFromScore`, `resolveDXRankLabel`, `DX_RANK_LABELS` and `DXRankLabel`. The windows, gauges and judging rules do not change.
  
  Replays and course replays that name the earlier id, as their ruleset or as the source of their gauge or BATTLE, are rejected as ones of an unknown ruleset.
- 9f8880a: Fix the judgment cue of an empty POOR, which named no lane, so a press by the 2P player of a two-player play showed on the 1P side. The cue now carries the lane pressed, as LR2 and beatoraja have it, in a one-player double play too.
  
  Tell more about an empty POOR (空POOR):
  
  - The judge cue (`PlayerJudgeComboSignalState`) and a judgment that a seek rebuilds (`PlayerUISeekJudgment`) say that it is one with `poor`, because an empty POOR takes no note.
  - The cue (`publishJudgeCombo` too) carries how early or late the press was for the nearest note in reach as `emptyPoorDeltaMs`. Its `deltaMs` stays absent, so the FAST / SLOW counts and the automatic judge timing do not change.
- c9da5d0: Judge KaleidBeat foot pedals independently of scratches and FREE ZONEs. `laneKeys.footPedal.fp` binds the pedal, and a replay records the FOOTPEDAL lane mode.
  
  - The pedal stays in place under lane shuffles, MIRROR and DP FLIP, and a pedal chart plays on seven keys even when its source channels suggest double play.
  - `recordReplay.chartPath` takes the source chart's path, and the replay's fingerprints are computed with it, so that a pedal chart keeps its identity when a `#RANDOM` branch or a battle mode leaves the pedal out.
  - Channel 17 is the pedal or the FREE ZONE it is outside the block in every `#CONDITIONAL` branch.
  - A course counts the pedal's notes in a stage the run never reached, and channel 26 stays the pedal in a NONSTOP course that is stitched as bmson.
- f8e9b21: `resolveGaugeClearPercent` gives the value at which a single play's recovery gauge clears, per ruleset, gauge and lane mode, so a caller can tell how far a failed play was from a clear without copying the gauge tables.
- b9cb5c2: Count every judged note of a play under LR2: the frame's `judgedNoteCount` lost one note for each empty POOR, so it never reached the chart's note count in a play that had any.
  
  Add `countJudgedNotes`, `countJudgmentTotals` and `resolveResultJudgments` to `@be-music/player-engine/ruleset`: the one count of the notes judged, the notes missed, the combo breaks and the BP, which the records, the replay results and every screen now read. `countResultJudgedNotes` (`@be-music/player-engine/replay`) reads a replay's result the same way.
- c5defea: Play KaleidBeat's extensions under every ruleset:
  
  - HLN long notes (mode 4) are judged once and tick the gauge. An HLN let go early keeps its head judgment and its gauge ticks.
  - Potion notes restore the gauge when held through. A frame's landmine notes carry `potion` for them, so that views can draw them apart from mines.
  - Dummy objects are drawn and never judged; `PlayerUIFrameNote` carries `dummy` for them.
  - Under `#OPTION STRICTMINE` the first mine or potion in reach on a lane takes a key press: it goes off inside the GREAT window, including just after the crossing, and the note behind it cannot be hit until it has passed.
  - A FREE ZONE placed by `SF`–`SI` is one judged note of its scratch lane: a PGREAT when every tap inside it was hit, a GREAT when it was pressed at all and a missed POOR otherwise. The taps inside it are not judged or counted, and a press inside it charges no empty POOR.
  
  Replays record the note type `potion`, `lnMode: 4`, `chartPlayOptions.options.strictMine`, and `zone` / `zoneInner` on the notes of a judged zone, and the simulators re-judge them. A potion that a lane option moved and a judged zone that DP FLIP moved keep the lane they were charted on, so that the Scoreboard can match them to the chart.
- 2e2d16b: Play a chart's long notes as the kind the chart gives them (`#LNMODE`, `#CNOBJ`, `#HLNOBJ`, bmson's `t`) under every judge ruleset. LR2 rules played every one as an LN, and DX Mode and plugout rules played every one as a CN or HCN, so the chart's kind had no effect there. A ruleset now supplies its windows and gauge ticks for the kinds its source lacks, and the note count, TOTAL and EX-SCORE total follow the kinds played (ADR 0063).
  
  - Add the Long Note Override (`PlayerOptions.longNoteOverride`: `AUTO`, `FORCE_LN`, `FORCE_CN`, `FORCE_HCN`). It leaves FREE ZONEs alone. A play in which it changed a note keeps no record.
  - Record `play.longNoteSemantics`, `play.longNoteOverride`, its change count and each changed note's `sourceLNMode` in replays. A replay without `longNoteSemantics` keeps the result it had; `hasLegacyLongNoteStructure` and `hasLegacyCourseLongNoteStructure` tell whether it compares with a play today.
  - Add `resolveReplayNoteStatistics`, which counts a replay's notes and judgments per kind as charted, as played and over the `#CONDITIONAL` branches taken.
  - Remove `longNoteStyle` from the ruleset and from `PlayerRulesetInfo`.
- f462e39: Fix the play options an LR2 GRADE course leaves on. `resolveLR2GradeCoursePlaySettings` and `resolveCourseStagePlaySettings` now also turn off the BATTLE mode, EXTRA MODE, GAMBOL, ADD NOTES, LOUDNESS and the note effects, as LR2 does when such a course starts. They reset only the settings they are given, so a host can pass any part of its options. ADD MINES, ADD LONGNOTES and SUPERLOOP stay on, as in LR2.
- 0439787: Add `AudioSession.backgroundSounds`: sounds a session plays beside the chart's own, each from a given second of the chart. The engine starts, pauses and seeks them with the background sounds; judgments, the end of the chart and replays do not depend on them. A stitched NONSTOP course lists each stage's `#MIDIFILE` in `NonstopStitchStage.midiFile`, and `assetPath` receives the new kind `midi` for it.
- db7a5d6: Add `resolveNextDXRank`, the DJ Rank above the one an EX score has and the points still missing, so a host can tell how close a record is to it.
- 4f6a872: NONSTOP courses are stitched by new rules, version 9. Replays made under versions 1 to 4 are still rebuilt by their own rules. A server that rebuilds NONSTOP runs needs this version before its players do, or it refuses their runs as made by an unknown version.
  
  How the stages are joined:
  
  - A note or sound that falls inside another stage's STOP keeps its own time. It sounded, and was judged, when the STOP began.
  - A note that starts while a long note of another stage is held on its lane is left out, as LR2's lanes do. Two such long notes could take each other's ends.
  - A note of the next stage where a long note of the stage before ends stays a note. In BMS output it became background sound. A long note that does become background sound no longer leaves its release sound behind in bmson output.
  - The title image of the first stage is kept, as are its loading and ready images.
  - Two notes that two stages have at one time are given to their own stages. They could go to each other's, and the stage results with them.
  - The stitched chart keeps the mines on a note or inside a long note, so that a replay recorded with them plays with them. A new play leaves them out.
  - KaleidBeat's extensions work across stages: the potions and dummy notes of a stage, its judged FREE ZONEs, and declared 4K, 6K and 8K keyboards. Where two stages meet, a later stage's zone that starts before the earlier one ends is left out, and overlapping zones on one side of a stage are reported (`overlapping-free-zones`) when their boundaries cannot be kept.
  - A `.bmd` stage plays its synthesizer sounds with its own SoundFont, which `assetPath` is asked for with the new kind `soundfont`, and its mines keep their damage.
  
  A stage cut out of a NONSTOP play is judged on the gauge of the whole play, whose note counts it carries (`play.course.gaugeNotes`, `ReplayGaugeNotes`). The values of its gauge came from the stage's own notes, so LR2's HARD took more for a miss than it had in the play. Stages of earlier course replays are corrected as well.
  
  Courses and their files:
  
  - A RANDOM MIX, or any other draft longer than LR2's course maker takes, has its connection after every stage (`createRandomMixCourse`, `finishCourseDraft`), and `withNonstopConnection` changes any connection of a course of more than ten stages and keeps the others. The hash held FADE after the sixth stage and later, and an edit made the course play with it.
  - Stitching a course of about 115,000 objects or more no longer throws a `RangeError`.
  - A table page with a character reference out of range, such as `&#x110000;`, loads. The reference stays as written.
  - A `.lr2crs` file with an unclosed `<course>` keeps the courses after it.
  - A replay with a `__proto__` key in its results is refused with a `ReplayParseError`. A course replay with one failed with a `TypeError`, and a single replay ignored it.
- 95e465e: Let a play start before its chart, so that a note at the chart's very start can be seen coming and pressed early. Such a note was on the judgment line the moment the play started.
  
  `openingMeasureSeconds` starts the play that long before the chart's second 0, and `resolveOpeningMeasureSeconds` gives the length LR2's blank measure has: one measure when a note or an invisible note stands at the start of measure 0. The chart keeps its times, so the play clock is negative until the chart starts. `AudioSession.start` is given the second the play starts at, and `@be-music/player-engine/lanes` exports the choices as `OPENING_MEASURES`.
  
  A replay records the length as `play.openingMeasureUs` and plays back from there. A replay without the field starts with its chart, as before.
- a0574ce: Add `LaneModeOptions.playSide`: on `'2P'`, `createLaneBindings` binds a 5 / 7 KEY chart's lanes to the 2P side's keys (`B H N J M K ,` and Right Shift by default, or the player's own 2P `laneKeys`), the scratch's second key on Right Ctrl. The lanes keep their channels. `preparePlaybackChart` passes it through.
- 7d6ade5: Count the play time of a course stage given up with ESC in seconds of play rather than chart time, which differ at a tempo other than 1. `chartToPlaySeconds`, `resolvePlayTime` and `resolvePlayedTempo` (`@be-music/player-engine/replay`) turn chart time into the time played at the tempo, the tempo changes and the chart's own speed a play ran at.
- 63e5d98: Charge a note one miss at most on 9 KEY under the `beatoraja` ruleset, as beatoraja does. A BAD leaves its note on the lane, where a press within GOOD can still take it; a note that drew an empty POOR draws no other; and a note that drew a miss goes by without a POOR. Such plays lost more gauge and counted more BP than in beatoraja. Re-judging follows the same rule, so an earlier 9 KEY replay can get another result.
  
  The judgments then no longer tell how many notes were judged, so summaries, frames, replay results and course results carry the count as `judgedNotes`. Hosts hear of a note that goes by without a POOR as the UI command `note-passed` (`PlayerUIPassedNote`), a judge cue and a seek's judgments mark a BAD that leaves its note (`keepsNote`), and a seek's snapshot lists the `passedNotes`.
- 05c4961: `practiceReadsJudgeRank` and `practiceReadsTotal` replace `practiceReadsJudgeRankAndTotal`, which was wrong for plugout: its rules read PRACTICE's TOTAL but not its JUDGERANK.
- 7608e3f: `fetchTableHeaderCourses` also returns the table's `symbol`, its `level_order` (`levelOrder`) and the key count its `mode` names (`keyMode`), so a host can list the table's charts by level in the table's own order.
- 32e39f5: `@be-music/player-engine/replay` exports `verifyReplayChart`, which compares a replay's `chart` section with a play fingerprint document, so a server can tell an edited replay from the chart it claims to have played. It checks the lane mode, each note's time rebuilt from the document's positions, measure lengths, BPM changes and stops, long notes, mines, the judge rank and TOTAL (absolute for a v0.21 bmson chart), and the judged FREE ZONEs with their lane, start, end and inner notes. A long-note or mine modifier may change only what it is defined to, and the count the replay reports for it must be the number of changes found.
  
  It reports one of three results:
  
  - `verified`.
  - `mismatch` with its reason.
  - `unchecked` for a play it cannot compare: an option that builds another chart such as EXTRA NOTE or BATTLE, a NONSTOP run, a chart's own NOTES option, a negative BPM or STOP, or a `#CONDITIONAL` block in which either player took a branch other than `#DEFAULT`.
  
  It accepts the mines on a note or inside a long note that an older replay holds: a play leaves such mines out now, but the replay plays back and re-judges with them.

### Patch Changes

- 6dd7ac5: Prepare large charts in time that grows with their size instead of its square: NOTES DOUBLE, D-BATTLE, BATTLE AS, 7 TO 9 and the mine options no longer search or shift the whole note list for each note. NANASI_ADD no longer fails with `Maximum call stack size exceeded` on a chart with a very large number of notes. Results and replays are unchanged.
- 18dff1a: Mark the FREE ZONE objects of `17` / `27` on the play's notes (`TimedPlayableNote.freeZone`), so that a view can draw them as zones. They are still judged by nobody, and the scratch notes inside them still count one by one, as in LR2 and beatoraja.
- 1cf55b8: A course played with Gauge auto-shift on BEST CLEAR or SELECT TO UNDER is judged again to the gauge and the lamp the run had. Re-judging started every gauge of the ladder from the reported one's value in each stage after the first, so a clear could turn into a lower lamp or a failure, and the Scoreboard could refuse an honest run of three stages or more. A stage cut out of a NONSTOP play carries every gauge of the ladder too.
- 14ced1e: Accept a course run with a stage given up before its last stage in `checkCourseReplayEligibility`: LR2's course gauge goes on past a stage given up while it holds, so such a run is an ordinary failed run. The reason `aborted` no longer exists there.
  
  Fix `rejudgeCourseReplay` reporting such a run as `truncated` under a ruleset whose course ends on the stage given up, when the run failed a later stage under the ruleset it was played with. The run is complete there, so it is `simulated`.
- b57cc38: Stop judging the notes that a long note of their lane covers, which nobody holding the long note could press. In BMS they are gone, as in LR2; in bmson their sounds play in the background, as in beatoraja. The branches of `#CONDITIONAL` blocks decide it as if they were written in place.
  
  A replay recorded before plays and re-judges with the notes it holds, but does not match its chart when it is checked against it (`verifyReplayChart`). A NONSTOP course leaves out such notes of each stage (stitching rule version 9); replays of earlier versions stitch as they did.
- 94b39a4: LN REMOVE and LEGACY NOTE now leave FREE ZONEs alone. They changed the zones as if they were long notes, which could mark a play as assisted or unranked on a chart that has no long notes, and made the Scoreboard refuse the play.
- 4bd9fd7: Fixes to held lanes, PRACTICE, seeking and re-judging:
  
  - A held scratch long note no longer ends when one of two keys on the scratch lane comes up, as when the turntable turns back. Under `lr2`, `dx` and `plugout` the lane now comes up with its last key, as LR2 reads the turntable's two directions as one button. `beatoraja` keeps its rule, by which only the key that started the note lets it go. Re-judging follows the same rule, so a replay with such a release can get another result than before.
  - PRACTICE no longer loses a press for the first beat of the next round. A press around the loop that hits one of the next round's notes is judged in that round, as early or late as it was made.
  - AUTO sought past a negative-BPM reversal draws the lanes where a play from the start draws them. It mirrored them at the second sought.
  - Re-judging under `beatoraja` runs the release margin of a long note on past a negative-BPM reversal, as the live play does. The margin never ran out there, so a replay with such a release can get another result than before.
- 47ead7e: A course replay keeps the TOTAL unit of the stages it did not reach (`totalUnit`), so that a v0.21 bmson stage, whose `total` is absolute, is re-judged by it.
- 3c5ad88: A live play now ends with the result that re-judging its replay gives where the two differed:
  
  - Each judgment is settled at its own instant. A live play judged a whole frame at once, and a key press before the judgments that had fallen due since the last frame. Near the top of the gauge, a Hell Charge tick and a miss in the same frame could then leave another final gauge, and the combo was wrong when a miss fell due just before a press.
  - A release that reaches the engine late, after a frame that ran past the time the key moved, is judged at its own time, as a press is. It was judged when the engine picked it up but recorded at its own time, so the end of a long note could be judged differently.
  - A key event that arrives after such a frame has settled a miss or a Hell Charge tick is judged and recorded right after that judgment, which LR2 and beatoraja never take back either. The replay put the key event before it.
  - Whether a key was down as a mine crosses the judge line is read in whole microseconds, the unit a replay records its inputs in. A key pressed or let go at the very microsecond of the crossing could be read the other way.
  - A long note that ends exactly where a negative BPM starts to scroll the chart back stays open in the play instead of being completed.
  
  Re-judging does not change in these cases, so recorded replays keep their results. It changes in one: a press on a lane whose long note is held, by a second key or a turn back of the scratch, sets off the lane's mines when re-judging as it does in the play. A replay with such a press can get another result than before.
- 205a22d: Run beatoraja's class gauges in single precision with its LR2 gauge set too (a course with `gauge_lr2`), as beatoraja does. They ran in double precision, so the gauge could end a rounding step away from beatoraja's.
- 32bcd2e: Judge a press as LR2 does near mines, long notes and empty POORs, in the play and on re-judging alike. A replay with such presses can get another result than before.
  
  - Mines (`lr2`, `dx`, `plugout`): while a mine is the lane's next object, a press goes to it alone. It judged the note behind the mine as well. A mine behind a note still to be judged waits for that note.
  - Empty POORs (`lr2`, `plugout`): only the lane's next unjudged note draws one, under `lr2` less than a second ahead. Notes already judged drew them too, so pressing a lane after its last note cost gauge.
  - BADs (`lr2`): the press goes on to the lane's next object in the BAD window even when that is a long note or a mine.
  - Keysounds (all rulesets but `plugout`): an empty POOR plays the note it is about, as in LR2 and beatoraja, and any other press the last note the lane has got to. It could play the note before.
- f0c2da2: Fix DP FLIP on a chart with a FREE ZONE on one side only: its replay could not be opened. The zone's column stayed on its side, so the moved zone was recorded as a long note. FREE ZONE columns now change sides with the notes.
- 149f95a: Judge every stage of a NONSTOP course by its own `#RANK` under beatoraja. A course of BMS stages kept the first stage's judge windows to the end unless one of them had a CN or HCN note, so the same `#RANK` was judged differently from course to course. A replay of such a course judges its later stages by their own rank from now on, so its beatoraja result can change.
- b5472de: Stitching a NONSTOP course takes time in proportion to its STOPs and objects. It grew with the square of the STOPs, so a course with very many of them took seconds. The stitched chart is unchanged under every stitching rule version, so earlier replays still open.
- 6e06d60: Fix the stages of a NONSTOP course replay. A run played with GOOD2BAD, GREAT2BAD or HELLJUDGE was saved with stages that left the chart's options out, so the replay could not be opened again. After a negative BPM the stages were judged differently from the run, and their changes of options, view and tempo stayed on the clock of the whole course.
- 1d08432: Take no 2P option for an assist on a chart without a 2P side. On a 9 KEY chart and a generic keyboard of more than 35 keys, a 2P AUTO SCRATCH that played nothing capped the clear lamp, and so did an assisted beatoraja lane option on 2P, because their lanes use 2P channels.
- 1aeb3bf: `diffReplayOptions` no longer allocates when the options are unchanged, which a play scene checks every frame.
- 84efc59: Fix plays whose result or replay did not hold what was played:
  
  - The 2P player of a two-player play is judged with the play's judge algorithm, LR2 GAMBOL and CUSTOM JUDGE, as the 1P player and the replay are. The live play judged them with the defaults.
  - A replay of LR2's corrected HAZARD (`DEATH-CORRECTED`) with Gauge auto-shift on BEST CLEAR or SELECT TO UNDER can be read back. It was refused for an unknown gauge.
- 76bd2a7: Scroll `#SPEED` charts as Bemuse and beatoraja 0.9.0 do: the value at the playhead scales the whole lane at once, where notes further up used to be spaced by the value at their own position. The first value holds from the start of the chart instead of being reached by a ramp from 1, and a negative value turns the lane over.
  
  A NONSTOP course gives a stage its first `#SPEED` from the stage's start and keeps the stages before it at 1 (stitching rule version 9). Earlier runs are still rebuilt by the rules they were played on.
- 5bc1118: Fix the 2P player of a two-player play getting a full-combo lamp after an empty POOR in the modes where it breaks the combo (beatoraja's 5-key and PMS). The summary carried the full-combo verdict for the 1P player only, so the 2P player's lamp fell back to the judgment counts and became MAX where re-judging the replay gave NORMAL. Both players now get their own verdict, in the summary and in the recorded `results.secondPlayer`.
- b6a8af4: A seek in a two-player play mixed both players' judgments into the one snapshot of the `seek` UI command. The snapshot is now the 1P player's and carries the 2P player's as `secondPlayer`, each with that player's own summary, combo, max combo and judgments. A one-player play's snapshot, double play included, is unchanged.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.20.0

### Minor Changes

- c942417: Add the live play's lane arrangement to `@be-music/player-engine/lanes`: `arrangeChartLanes` applies DP FLIP, the BATTLE arrangements, each side's lane option, a chart's ALL / ALL+ shuffle and M-RAN to a prepared chart and returns the seeds it drew from, and `applyRandomMode`, `applyBattleRandomMode`, `pairTwoPlayerTwins`, `flipDPChannel` and `collectLR2SortObjects` expose its steps. They draw only from the seeds and the random the caller passes, so any host arranges a chart as the web player does.
- a22150a: `ReplayRecordPolicy.leaderboard` is renamed to `ReplayRecordPolicy.scoreboard`, following the Leaderboard's rename to the Scoreboard; its values (`'main'`, `'assisted'`, `'unranked'`) are unchanged.

### Patch Changes

- fd2d852: A live course run that went on past a stage given up with ESC under LR2's course gauge ended with a clear lamp instead of FAILED. The course result now sums live stage results, which are labelled `be-music/native`, under the stage replays' judge ruleset, so LR2's rule that such a course is FAILED applies.

## 0.19.1

### Patch Changes

- bae5771: Finish a reversed stage automatically when the reversing update exhausts LR2's internal event queue or passes the song deadline. Record that completion for replay playback.
- 8160de2: Mirror judging and drawing from the update that activates negative BPM, record it for replay, and wait for stage exit after reversal.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`

## 0.19.0

### Minor Changes

- 20647d7: A course stage given up with ESC now follows the course gauge's source, as the stage failure rule does: LR2's course gauges go on to the next stage while the gauge is at 2 % or more and the stage judged a GOOD or better, as LR2 does, and the course lamp is FAILED in the end; beatoraja's class gauges (and the `dx` courses that run on them) and plugout end the run, as before. Before, every gauge ended the run, which LR2 does not.
  
  - `courseGoesOnAfterGivingUp` (from `@be-music/player-engine/course`) states the rule.
  - `CourseRun.giveUp` returns `'next'` or `'finished'`, and `CourseRun.goesOnAfterGivingUp` asks before recording; an endless run always ends on a stage given up.
  - `simulateCourseReplay` stops at a stage given up where the target's course gauge ends the run, and `rejudgeCourseReplay` marks a run that ended on one `truncated` under a ruleset whose course gauge goes on.
  - A course on LR2's course gauge under another judge ruleset is FAILED when a stage in it was given up, as it is under LR2's own.
- 44c1cd2: A gauge pick can now name its source (`lr2:HARD`, `beatoraja:EX-HARD`, `dx:ASSIST-EASY`) and keeps it under every judge ruleset: that source's gauge table and TOTAL reading, auto-shift ladder, fallback gauge, course gauges and clear lamp. `PlayerOptions.gauge`, replays (`play.gauge`, `play.gauge2P`) and re-judging accept it, a result names the source in `gauge.source`, and `splitGaugePick`, `isGaugePick`, `gaugePickType`, `resolveGaugePickSource` and `qualifyGaugePick` are exported. A bare gauge still means the judge ruleset's own.
- 43d7dcc: Add `givenUpCourseStageShowsResult` to `@be-music/player-engine/course`: whether a course stage given up with ESC shows its result as FAILED before the run goes on or ends. LR2 shows it once the stage judged a GOOD or better; a gauge of another source shows none.
- e082961: LRX chain notes play as plugout plays them: in a judged play, each press that sounds a note (an empty press included) plays the chain notes tied to it, each as long after the press as it follows the note in the chart, and without a press they stay silent. Before, they played in the background at their own times; AUTO play still does that. A replay sought past a press starts its chain notes partway, as it does the press's keysound.
- e047118: A NONSTOP course of LRX stages stitches into an LRX chart that keeps each note's sound values, chain notes and hidden notes, with its long notes as CNs. A course that mixes LRX with BMS or bmson, or LRX stages of different lane types, is refused (`lrx-mixed`, `lrx-layout-mismatch`).
- ff63f41: Replays and ruleset chart facts record an LRX chart's format as `lrx` instead of `bms` (`chart.sourceFormat`). Its rank and TOTAL still read as a BMS chart's. Readers before this change reject such a replay.
- df75926: Add `parseN2XCourseFile`, which reads a Nanasi Groove 2 chart list (`.n2x`, the `bmslist` Toy Musical 3 ships beside its charts) as an EXPERT course of its charts in order, without the unlock conditions. Its stages name their charts by the new `CourseStageRef.path` until a host binds them to the charts' hashes, and the course's source is `{ format: 'n2x' }`.
- 1052017: Export `arrangeChartPlayLanes`, the engine's arrangement of a chart's nanasigroove `774:RANDOM_*`, so a host plays a chart's ALL / ALL+ with the same shuffle under every judge ruleset instead of through an LR2 or beatoraja lane option.
- 85b23e9: nanasigroove's GOOD2BAD and GREAT2BAD keep every judgment and move the gauge as a BAD instead of collapsing the judge windows, HELLJUDGE narrows each window by nanasigroove's own ratio (PGREAT and GREAT 3/8, GOOD 1/3, BAD 1/4) instead of halving it, and ADDMINE places nanasigroove's mines through the new `NANASI_ADD` mine option. `PlayerOptions.playerChartPlayOptions` lets a player select GOOD2BAD / GREAT2BAD and HELLJUDGE. Replays recorded before this keep their earlier readings.
- f810c7d: NOTES DOUBLE, COPY and DBLCOPY now convert the chart as nanasigroove does: DOUBLE copies whole lanes into others in nanasigroove's order and keeps one object per instant on each lane, COPY leaves the mines on 1P, and DBLCOPY copies before it doubles both sides. DOUBLE runs on 5, 7, 9, 10 and 14 KEY and is diagnosed as unsupported elsewhere. A version 1 or 2 chart gameplay program keeps the earlier mirror-lane reading, so existing replays play as recorded.
- f76ec33: A play of the player's own nanasigroove NOTES COPY or DBLCOPY that copied the chart is now classified `no-save` (source `be-music`, `nanasi-notes:COPY` / `nanasi-notes:DBLCOPY`), since a record is of the chart's own key mode; a chart's own COPY and the player's DOUBLE, GOOD2BAD / GREAT2BAD and HELLJUDGE are unchanged. The replay records the player's options apart from the chart's in `play.playerChartPlayOptions`, which must match `chart.chartPlayOptions`, and `PlannedPlay` takes them so the planned record policy names the COPY as conditional.
- 4f52262: Adds the `plugout` judge ruleset (revision `plugout/0`), plugout4 -ARCADE EDITION-'s rules read from its executable: fixed windows by rank, charge long notes whose end is a release (a key held 200 ms past the end and an early release are BADs, a scratch held to the end is a PGREAT), the NORMAL / EASY / HARD / HAZARD gauges and their EX variants, course gauges with grade lives, a score out of 100,000 and lamps up to PERFECT. It is in `RULESET_IDS`, replays and re-judging accept it, and the new gauge picks `EX-GROOVE`, `EX-EASY` and `EX-DEATH` reach the EX gauges.
  
  It also follows these plugout rules:
  
  - A single play keeps going when a survival gauge empties, as plugout plays the chart to its end.
  - After a BAD the same press judges the lane's next note when that note lies less than 3 ms after the press.
  - AUTO SCRATCH only sounds its notes, which are neither judged nor counted.
  - An LRX chain note that starts its lane is judged but left out of the note count; replays mark such notes `uncounted`.
  - A press with nothing to judge plays plugout's lane sound cursor: the last note a press judged, the lane's next note after a long note is let go, or a hidden note that played since, starting from the lane's first note.
- 8629029: Export `resolvePlugoutScore` from `@be-music/player-engine/ruleset`, so a host can show plugout's 100,000-point score for a summed course result.
- 466992b: PRACTICE can now play on another source's gauge under any judge ruleset. `PlayPractice.gauge` takes a source-qualified pick such as `beatoraja:ASSIST-EASY` under LR2 rules, which plays on that source's PRACTICE gauge and TOTAL reading with the judge ruleset's windows, as a qualified gauge pick does (ADR 0019). `splitPracticeGaugePick`, `isPracticeGaugePick` and `qualifyPracticeGaugePick` are exported.
- 54b7ba7: A looping PRACTICE play no longer drops the first beat of its bars: the seek back to the loop's start rebuilt the judge up to the time it overshot the end, so the notes on the range's first beat counted as already passed, and AUTO skipped them too. `applySeek` takes a `judgeFromSeconds` that the judge and the realtime audio go to, while the clock goes on from the time sought.
  
  A loop of picked bars is now seamless with rest bars after them too (`isSeamlessPracticeLoop`): it goes back the moment it reaches its end and draws the next round's notes through the rest, instead of waiting for the last judgments and dropping the next round's notes onto the lanes.
  
  `PlayPractice.carriedLongNotes` keeps a long note that starts before the range and ends in it, and starts the play early enough to play it from its head.
- 7beff90: A PRACTICE play can now rest more or fewer bars around its range. `PlayPractice.restBarsBefore` and `restBarsAfter` (each absent is 1, as before; 0 starts and ends at the range itself) set how many whole bars `resolvePracticePlayWindow` adds before the first bar picked and after the last.
- 7ac0588: A PRACTICE play's first notes no longer start on the judgement line, and a loop with no rest after the bars no longer jumps. The first round starts a bar before the range even with `restBarsBefore` 0 (`PreparedPlaybackChartData.practiceLoopStartSeconds` is where each loop goes back to). With `restBarsAfter` 0 a looping play goes back the moment it reaches the range's end, carrying the time past it, and `renderNotes` draws the next round's notes past the end, so the loop runs on without a seam.
- 2671bdb: Export `resolveChartPlayProgram` from `@be-music/player-engine/replay` so players and replay verifiers can share the rules for resolving effective chart options and identifying which options the player contributed.
- c06e0c4: Replays can record each input source's device name, off by default. `InputSource.deviceName` carries the name a host reported (a browser's `Gamepad.id`), and the recorder keeps it in `play.inputSources` only under the new `ReplayRecordingOptions.includeDeviceNames`, with control characters removed and cut to 128 characters. `createInputSourceTable` takes `{ deviceNames: true }` to keep names, and `parseReplay` validates `deviceName` when present. The name is not part of a source's identity and judging never reads it.
- 137ca20: Add `AudioSession.scheduleEventAt(event, outputSeconds)`: a session whose write head (`scheduledSeconds`) runs ahead of its output now gets each realtime sound the engine queues (background sounds, `#xxx97` / `#xxx98` volume changes, AUTO play's keysounds) with its due time on the output clock, so it can start it exactly then instead of on the tick that queued it. Sessions without it are unchanged: those sounds still go through `triggerEvent`.
- a66eb4c: `fetchTableHeaderCourses` now returns the header's `data_url` as `dataURL`, resolved against the header URL, so a host can look up where to download a course's stages in the table's song list.

### Patch Changes

- 22bbaca: Under the `dx` ruleset a bare `DEATH` or `DEATH-CORRECTED` gauge outside a course is now refused with a `RangeError`, as every other bare gauge a ruleset lacks is (LR2's EX-HARD, the attack gauges outside LR2). It used to play silently as EX-HARD, while re-judging refused it and the Options dialog returned it to GROOVE. Re-judging now reports such a replay as `not-simulated` (`gauge`) under its own ruleset too, instead of failing inside the simulation. Other rulesets that accept the gauge use the old EX-HARD curve to recover the failure time. A course stage still plays `DEATH` on the class gauge, and another source's pick (`lr2:DEATH`) keeps its source's gauge.
- 5d09a8b: Under the `dx` ruleset a charge-note release inside the GOOD window is now a PGREAT, as community documentation of the game says GREAT and GOOD releases are upgraded to PGREAT; before, the borrowed beatoraja tail windows gave a GREAT or GOOD. The GOOD and BAD bounds and the empty-POOR window stay provisional, borrowed from beatoraja.
- 25c7a78: Mines under AC judgment now follow LR2's mine policy instead of a provisional rule of their own: a key-down detonates a mine only ahead of the judge line, inside the GREAT window, a held key detonates it at the crossing, and each hit counts one POOR without breaking the combo. AC has no mines, so this is a Be-Music extension; replays re-judge under the imported policy.
- 6405831: Speed up practice gauge validation, judgment window calculation, course stage setup, and replay simulation.
- 756f025: A host that aborts `holdAfterChart` before the chart is over now ends the play as soon as nothing is left to judge, instead of running on to the chart's end, so a play finished by ESC after its last judgment reaches its result without waiting out the remaining background sounds.
- e670c0d: NONSTOP carries a stage's `#EXWAVxx` `r` rate and drops an `#EXWAVxx` a later `#WAVxx` of the slot redefined.
- 6beeec5: beatoraja's gauges now run in single precision, as Java `float` does: the table, its TOTAL, LIMIT_INCREMENT and MODIFY_DAMAGE scaling, each delta and each sum round to float32, so a gauge near a border clears or fails as in beatoraja. LR2's per-note GROOVE and EASY gain is divided in float32 (`total / (float)notes`) while HP stays double.
- 6587aa7: LR2's GRADE-course reset of the EASY and G.ATTACK gauges accepts a source-qualified gauge pick: it reads the gauge type and keeps the source, so `beatoraja:EASY` plays the course on `beatoraja:GROOVE`.
- 64e6091: Under LR2 judgment, `#DEFEXRANK` and `#EXRANKxx` now scale the `#RANK 2` windows by their percentage, the base value the command's definition names: `#DEFEXRANK 120` is ±21.6 / ±48 / ±120 ms, where it was ±19.8 / ±52 / ±112 ms by interpolation between LR2's NORMAL and EASY ranks. bmson `judge_rank` and PRACTICE's JUDGERANK keep the interpolation. Replays re-judge with the new windows.
- c834489: Support scratch destinations in LR2 S-RANDOM, SCATTER and CONVERGE while preserving their note placement and record rules.
- 201567f: An LRX chart's play ends where plugout ends it: at its end-of-song note, else 3 s after its last sound note.
- 1d99037: Count a sample with its own rate or release correctly in the debug estimate of the voices playing.
- 1476911: Lay out Nanasi Groove 2 `.n2s` charts as PMS: a 9 KEY chart named `.n2s` takes the PMS lane layout, and a NONSTOP stage from an `.n2s` file stitches as a `.pms` stage.
- 66d9c26: A chart's nanasigroove `774:RANDOM_RANDOM+` is recorded in the replay as its own lane value `RANDOM+` instead of beatoraja's `RANDOM-EX`, so a replay no longer reads as if the player chose beatoraja's option. The shuffle is unchanged, and replays recorded before keep `RANDOM-EX`.
- 939102b: A stitched NONSTOP chart now carries its first stage's `#STAGEFILE`, `#BANNER` (through `assetPath`), `#PLAYLEVEL` and `#DIFFICULTY`, as it does `#BACKBMP`, so the decide and play screens show the stage file and banner the NONSTOP entry stands for; before, they showed none. The map gives each stage's as `map.stages[].stageFile`, `banner`, `playLevel` and `difficulty`.
- 18ae6ef: Speed up replay re-judging and ruleset resolution, which had become several times slower:
  
  - `resolveRulesetConfig` counts a replay's notes in one pass and resolves a lane mode's scratch lanes once, instead of looking them up through the play-mode table on every call.
  - Gauge picks are split by one table lookup, and bare picks skip the split.
  - beatoraja's float32 gauge tables and class gauge rows are built without per-call closures and copies.
  - `applyChartPlayOptions`, `createInputSourceTable`, `resolveCourseStageStartGauge` and the course and record lamp helpers build their results without spreading optional fields or deleting absent keys.
- 36d265d: Reuse the valid PMS RANDOM_PLAYABLE permutations when consecutive plays have the same chord constraints, and shorten the scan needed to read the selected permutation.
  
  Generate replay gauge histories from one simulation and find the closest notes for NONSTOP course inputs with a binary search.
- 4cd9ff3: Resolve ruleset facts for unplayed course stages without preparing audio, rendering, or playback state.
- c74ca09: A difficulty table's course read from `md5` now takes its stages' titles from the header's `song_title` (an extension some tables such as Stardust add) instead of the `course N` placeholder, so a stage that is not in the library shows its song.
- Updated dependencies: `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.18.0

### Minor Changes

- 5f343fc: Add LR2's mania chart options and GUIDE SE, follow LR2's HAZARD, lane options and STOP handling more closely, and keep each stage's rules in NONSTOP stitching.
  
  - Add beatoraja's GUIDE SE to the audio session contract: `AudioSession.playGuideSound`, called with the judgment's sound (`resolveGuideSound`, `GUIDE_SOUNDS`) as the engine judges. The `judge-combo` effect says when its POOR takes no note.
  - Add LR2's mania option GAMBOL under LR2 rules: `PlayerOptions.lr2Gambol` (1 or 2) fixes the judge windows at VERY HARD, or with GREAT and GOOD narrowed to 12 ms, as the chart opens and at each NONSTOP rank object. Replays record it as `play.lr2Gambol`, and replay simulation applies it.
  - LR2's HAZARD (`DEATH`) now needs HP 80 or more at the end of a single chart to clear, as LR2's CheckClear checks it like GROOVE, so a mine can leave a surviving run FAILED. The new gauge pick `DEATH-CORRECTED` is the same gauge clearing by survival; other rulesets read it as their DEATH, and LR2 PRACTICE offers it so players can try the survival clear border. `GaugeSpec` takes an optional `clearBorder`.
  - Add LR2's mania chart generators ADD NOTES, LOUDNESS, ADD LONGNOTES and ADD MINES: `PlayerOptions.lr2Mania` holds a rate per generator, and one seed feeds every draw. Replays record `play.lr2Mania` (rates, seed, counts) with the generated chart. ADD NOTES and LOUDNESS are classified `no-save`, ADD LONGNOTES and ADD MINES `light`.
  - LR2's nine-key S-RANDOM and CONVERGE can now place a note on the 2P scratch, outside the PMS playfield, as LR2's inclusive draw does (`randomizeSRandomNotes` and `randomizeLR2ConvergeNotes` take an `outside` destination). The corrected `S-RANDOM-CORRECTED` and `CONVERGE-CORRECTED` keep to the nine keys; the corrected CONVERGE is classified like CONVERGE. `randomizeLR2ConvergeNotes` also takes `targetOutside` for LR2's 2P target past the keys.
  - Add LR2's mania option SOFTLANDING as the scroll modifiers `SOFTLANDING-1` and `SOFTLANDING-2`: a scroll factor between a half and double is drawn at each measure, and at LEVEL 2 at each note and mine as well. Only the scroll changes; note times and judgment stay as written. Replays record the drawn `play.scrollModifierTimeline` and play it back.
  - RANDOM is no longer a source-qualified option: LR2, beatoraja and AC all shuffle the keys once for the whole chart, so it is one bare value, and AC's S-RANDOM resolves to LR2's (`lr2:S-RANDOM`), which places notes the same way. Older values `lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM` and `dx:S-RANDOM` still resolve, through the new `canonicalOptionValue`; the new `optionValueSources` names the sources a value belongs to (`lr2:S-RANDOM` is LR2's and AC's).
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

- 02ce548: Make a RANDOM MIX one draw, and leave FREE ZONE out of the NONSTOP long-note check.
  
  - Remove `loops` from `RandomMixConditions` and the `RANDOM_MIX_MAX_LOOPS` export: a RANDOM MIX is one draw. `normalizeRandomMixConditions` drops a stored `loops`.
  - A NONSTOP stitch no longer switches to per-note bmson long-note types because of a stage's FREE ZONE notes, which are not long notes.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/chart-parser@0.7.1`

## 0.16.0

### Minor Changes

- e7926a5: Record each input's source, narrow a RANDOM MIX by conditions, and estimate a missing #DIFFICULTY.
  
  - Replays now record the physical input of every press and release (#605): `play.inputSources` lists each source once (`kind` `key` / `button` / `turntable`, a coarse `device` `keyboard` / `controller` / `touch`, a normalised `label`, and a turntable's `direction` `up` / `down`), every `ReplayInputEvent` names one by its required `source`, and `tokens` is gone. `play.analogScratch` optionally names how a host turned an analog turntable axis into presses. `parseReplay` checks unique ids, sources that resolve and turntable directions, and rejects replays recorded before input sources instead of guessing. A source never carries device-identifying data.
  - Under beatoraja the scratch rules now follow `JudgeManager`'s `sckey`, in the live judge core and in `simulateReplay` alike: a back-spin scratch ends on a press from another source than the head's (also under That-Which-Must-Not-Be-Named), a release of the head's own source that would judge POOR ends it as a POOR, and a scratch LN is let go only by its head's source. A scratch hold started by a source with no counterpart on its lane (a touch zone, a controller button) plays a lenient rule: any fresh press ends the back-spin scratch. LR2 is unchanged. `ScratchSpin` is now for display only.
  - New on `@be-music/player-engine/lanes`: `InputSource` and its `InputSourceKind` / `InputSourceDevice` / `TurntableDirection` types (also on `./signals`), `createInputSourceTable`, `inputSourceKey`, `isSameInputSource`, `keyboardInputSource`, `hasScratchCounterpart`, `endsBackSpinScratch` and `releasesScratchHold`; `isReverseScratchSpin` is removed. New on `./replay`: `parseReplayInputSources`, `parseReplayAnalogScratch` and `UNKNOWN_INPUT_SOURCE`. The `lane-input` and `kitty-state` commands take an optional `source` for controllers and touch, `PlayerOptions.replayInputSources` passes a replay's table with `replayInputs`, and `recordReplay.analogScratch` records the analog algorithm.
  - Add the RANDOM MIX conditions and a draw one stage at a time to `@be-music/player-engine/course`: `RandomMixConditions` (including `estimateDifficulty`, which narrows a chart without `#DIFFICULTY` by `RandomMixCandidate.estimatedDifficulty`) with `normalizeRandomMixConditions`, `matchesRandomMixConditions`, `filterRandomMixCandidates`, `listRandomMixKeyModes`, `resolveRandomMixCount`, `isRandomMixKept`, `drawRandomMixStage` (which reads a chart's BPMs only for the charts it walks, with randomness passed in) and `createRandomMixCourse`. `CourseRun` takes `{ endless: true }` for a run without a last stage, to which a host adds stages with `appendStage`.
  - Add `estimateDifficultyFromNames`, which reads the `#DIFFICULTY` (1 BEGINNER … 5 INSANE) a chart that names none suggests from its subtitle, the bracketed parts of its title, its bmson chart name and its file name (`[SP ANOTHER]`, `_hyper`, `7a`, `SPH`, `EX2`), `estimateDifficultyFromNoteCount`, beatoraja's note-count fallback (under 250 notes BEGINNER … 2000 and over INSANE), and `resolveDisplayedDifficulty`, which returns the declared value or an estimate with its `basis` (`chart`, `names` or `notes`). Both are exported from `@be-music/player-engine/display`; the rules were tuned on charts that do name their difficulty, where they agree with the declared value 97% of the time (the note count, 60%).

## 0.15.1

### Patch Changes

- 1b42f04: Allocate less in the judge loop and on each key press.
  
  - The judge loop allocates far less per frame: it no longer builds empty due lists, sorts empty long-note and HCN maps, or allocates AUTO SCRATCH closures on frames where nothing falls due. Play notes and mines now carry every field from creation in one order (absent fields are `undefined`), and the head-only long-note modifier clears tails by assignment instead of `delete`, so V8 keeps them in one hidden class instead of dictionary mode.
  - A play with a UI no longer builds the judge cores' `trace` effects, which only the terminal log writes and a UI play discarded on every judgment. The manual and AUTO judge configs take a new optional `omitTraceEffects`; absent, traces are emitted as before. A key press also allocates less: the re-press set and held long-note list are built only when a long note is held, the LR2 re-judge chain is called directly instead of through a closure, the judge-reach bounds no longer build an array per press, and old lane-hold spans are pruned in place instead of with `splice`.

## 0.15.0

### Minor Changes

- b8c1b0e: Add configurable lane bindings and physical-input replay metadata.

  - Accept `LaneModeOptions.laneKeys` in lane preparation and 7-to-9-key conversion. Export `LANE_KEY_CONFIG`, `laneKeyLabel`, and their types so hosts can build key configuration screens for 5 / 7 / 10 / 14 KEY and 9 KEY layouts.
  - Include Space in the default 1P scratch input tokens alongside Left Ctrl; hosts retain ownership of pause shortcuts.
  - Accept an optional `code` on lane-input and key-state commands and preserve it on replay input events. Record START / SELECT through the new `control-input` command and `play.controlInputs`.
  - Keep physical-input metadata diagnostic: replay simulation and rejudging ignore it, and older replays without it remain readable.
  - Publish scratch direction through UI commands so hosts can animate turntable input without changing judgments.

## 0.14.0

### Minor Changes

- 1901a38: A back-spin scratch (a CN / HCN on a scratch lane) under beatoraja and That-Which-Must-Not-Be-Named now has its tail judged on a reverse spin instead of the release, as beatoraja does: a release no longer settles it, and a tail never spun back is a missed POOR. LR2 keeps playing every long note as an LN.
  
  Each scratch press carries its spin (`'cw'` / `'ccw'`): the `lane-input` command takes a controller's reported direction, keys follow the odd-even rule over the scratch lane's keys (Shift, then Ctrl or Option / Alt), and replays record it as `spin`, so replays and the replay simulator reproduce the tail. Input with no direction (a touch lane sends `spin: null`, or an ANY KEY press from a non-scratch key) turns a BSS back with any fresh press, so touch players can clear BSS tails.
  
  New exports on `@be-music/player-engine/lanes`: `createScratchSpinByToken`, `resolveScratchSpin`, `isReverseScratchSpin`, `isScratchSpin` and the `ScratchSpin` type (also on `./signals`); `LaneBinding` gains `inputKeys`.
- f01f2ec: A hell charge note (an HCN, a hell-charge back-spin scratch included) now reports its gauge ticks to the UI: the judge core sends a `hell-charge` command (`channel`, the head's `beat`, `state`: `'gaining'` / `'draining'` / `'passed'`) each time the note switches between filling and emptying the gauge, and once its tail has passed. A replay sends the same commands as the play it records, and a replay seek announces the notes passing the judge line again. The `PlayerUIHellChargeState` type is exported from `./signals`.
- b709e15: PRACTICE can loop its range in place, measured in bars:
  
  - With `practice.loop: true` (`PlayPractice.loop`) a practice play goes back to its start where it would end — once every note in the range is judged, or its gauge empties — instead of finishing, as a seek there does: the judge, score, combo and gauge return to the practice settings, the audio stops what still rings, and the host gets a `seek` UI command and a frame of the next generation. The play then ends only at an interrupt.
  - The lead-in and the end are measured in bars instead of seconds, so they line up with the music: a practice play starts at the head of the bar before the one the range starts in (the chart's start in the first bar) and ends, or loops, at the head of the bar after the one its END TIME lies in, read from the resolved chart's bar lines through BPM changes, `#xxx02` measure lengths and stops (`resolvePracticePlayWindow`). The prepared chart reports the start as `practicePlayStartSeconds`. Without an END TIME the play still runs 1000 ms past the chart's end; beatoraja uses 1000 ms on both sides.

## 0.13.0

### Minor Changes

- 964a744: Add ANY KEY (That-Which-Must-Not-Be-Named PC's assist, #751) as `PlayerOptions.anyKey`: each press takes the nearest unjudged note in reach on any lane, the scratch included, a chord takes as many presses as it has notes, and a long note stays held until the key that took its head comes up. The replay records `play.anyKey` and keeps each key's own lane in `inputs`, and replay playback and `simulateReplay` route the presses again by the same rule, so they agree. `classifyReplayAssists` classifies it `any-key` from the `dx` source as `no-save`, so a play with it keeps no record and is stored unranked.
- f2de2f7: Assisted plays no longer count as ordinary records. `@be-music/player-engine/records` adds one deterministic resolver: `classifyReplayAssists` classifies each recorded option by its own source (LR2, beatoraja or That-Which-Must-Not-Be-Named) as `light`, `assist` or `no-save`, and `resolveRecordPolicy` / `resolveReplayRecordPolicy` give each judge ruleset's consequences. LR2 caps the lamp at EASY and keeps separate lamps for D-BATTLE, SP TO DP and EXTRA MODE, beatoraja awards LIGHT ASSIST EASY or ASSIST EASY, `dx` awards ASSIST EASY, and all three keep only the lamp and play count. `applyRecordPolicyLamp`, `resolveAssistClass` and `resolveCourseRunAssistClass` are exported too. `mergeBestRecord` takes an optional policy, `courseRunKeepsRecord` refuses a run with an assisted stage, `checkReplayEligibility` returns the play's `assistClass` and marks a `no-save` play unranked, and `checkCourseReplayEligibility` marks an assisted run unranked as `assist`.
  
  LIGHT ASSIST EASY is a clear lamp of its own, between ASSIST EASY and EASY, and beatoraja's ASSIST EASY gauge now clears on it, as beatoraja does. Stored lamp ranks are append-only: ranks 0 to 9 keep their lamps and LIGHT ASSIST EASY is 10. Compare lamps with the new `clearLampOrder`, `compareClearLamps` and `compareClearLampRanks`, because `clearLampRank` is no longer an order.
- 924461a: A chart's gameplay options now take effect, and the play records them in `chart.chartPlayOptions` (`PlayerOptions.chartPlayOptionProgram` replays a recorded program):
  
  - `GOOD2BAD`, `GREAT2BAD` and `HELLJUDGE` narrow the judge windows in live play and in replay simulation.
  - The new `applyChartPlayOptions` puts a chart's RANDOM and ADDMINE in place of the player's lane and mine options for a host; when no host prepares the chart (the terminal), the engine applies them itself. A chart-forced arrangement is not counted as the player's lane assist.
  - NOTES: DOUBLE adds a partner on each key note's mirror lane, COPY plays a 5 / 7 KEY chart as 10 / 14 KEY with the 2P side its mirror image (in place of the player's battle conversion), and DBLCOPY does both. `preparePlaybackChart` takes the conversion as `chartNotes`; a course stage leaves COPY out to keep its key mode, and `chartProgramCopiesChart` with `RecordPlayKind.chartCopyLeftOut` keeps such a stage out of the chart's record. `resolveEffectiveChartPlayOptions` narrows a chart's program to what takes effect, and `resolveChartNotesPlayVariant` gives the variant it plays as.
  - `GAMELEVEL` / `EXTRA` select the gauge of a live play in place of the player's pick (both players' in a two-player play), except in a course stage, PRACTICE and a replay. The new `resolveChartGaugeType` in `@be-music/player-engine/ruleset` maps each pair onto the ruleset's own gauges, and the replay records the gauge played.
  - NONSTOP diagnoses these options per stage instead of applying them.
- ec09caa: Replays record chart-authored HIDDEN (including M-SUDDEN), CHANGE-HS and the visual CRAZY options in `chart.chartOptions` version 3, and engine frames publish them in `chartOptions`. Replay parsing accepts versions 1 to 3 and rejects a field or value of a later version than the recording's own, so an older recording never activates them. NONSTOP stage programs carry them too. They change no judgments, score or record eligibility.
- 5f7d403: Add the player's dan rank to `@be-music/player-engine/records`, so a host can keep the highest dan cleared per key mode:
  
  - `DAN_RANKS`, `DanRank`, `isDanRank`, `danRankOrder` and `higherDanRank` define be-music's dan ladder, from 十級 through 初段 … 十段, 中伝, 皆伝 and the 発狂 dans up to Overjoy.
  - `resolveCourseDanRank` reads the dan a course certifies from its name, and `formatDanRank` names a rank the same way.
  - `resolveCourseRunDanRank` grants that dan only for a cleared GRADE course, and `resolveDanCourseKeyMode` picks the key mode it counts for.
- b4ff0cd: PRACTICE and gauge auto-shift work under every judge ruleset instead of throwing outside beatoraja:
  
  - PRACTICE reads its settings under the judge ruleset: `PracticeRules.gauge` is one of the ruleset's own gauges (`resolvePracticeGaugeTypes`), LR2 reads JUDGERANK on its `#RANK` table and uses TOTAL as is, and AC sets only the gauge. `BeatorajaPractice` / `BeatorajaPracticeRules` are renamed `PlayPractice` / `PracticeRules`, and `BEATORAJA_PRACTICE_GAUGE_TYPES` moves beside `LR2_PRACTICE_GAUGE_TYPES`, `PRACTICE_GAUGE_TYPES`, `isPracticeGaugeType`, `resolveDefaultPracticeGauge` and `practiceReadsJudgeRankAndTotal`.
  - Gauge auto-shift shifts along each ruleset's own gauge ladder (`resolveGaugeShiftLadder`): LR2 EASY, GROOVE, HARD, DEATH and its course gauges, AC ASSISTED EASY to EX-HARD and the class gauges in a course. SURVIVAL TO GROOVE falls back to the ruleset's default recovery gauge from a survival gauge only, and both players of a two-player play shift.
  - `resolveGaugeEndOnFailure` drops its ruleset parameter, and `GAUGE_AUTO_SHIFTS` lists the policies.
  - The replay parser accepts every ruleset's ladder gauges in `gauge.values` and a course carry, so a gauge auto-shift play re-judges under every ruleset.
- 06f4dcb: Re-judging a replay under another ruleset no longer throws or silently drops an option it cannot read, as ADR 0019 decides. `@be-music/player-engine/replay` adds `rejudgeReplay`, `rejudgeReplayRulesets`, `rejudgeCourseReplay` and `findReplayNotSimulatedReason`, which answer `simulated`, `truncated` (a run that ended where its gauge emptied, judged only up to that point under a ruleset whose gauge would have survived) or `not-simulated` with the reason (`gauge`, `custom-judge`). `SimulateReplayOptions` adds `onFailure`, which hears when the survival gauge empties.
- 29943ee: Add `resolveReplayJudgmentTimeline` to `@be-music/player-engine/replay`: it re-simulates a replay and lists every judgment in scoring order with its lane, note, time and the running combo, EX score and gauge. `simulateReplay` takes an `onJudgment` observer for the same events; observing changes nothing it derives. A replay ghost plays back from this timeline.
- 602a356: Play options that name a different algorithm in each source can now carry it, as ADR 0019 decides. `@be-music/player-engine/ruleset` adds the registry `QUALIFIED_OPTION_SOURCES` (RANDOM, S-RANDOM, CONVERGE and the one-player BATTLE) and `splitOptionSource`, `optionValueName`, `resolveOptionSource`, `qualifyOptionValue`, `migrateOptionValue`, `isQualifiedOptionName` and `isKnownOptionSource`; `@be-music/player-engine/lanes` adds `isOnePlayerBattleMode`. A bare value stays the judge ruleset's own, so existing replays keep their meaning.
  
  `beatoraja:BATTLE` and `dx:BATTLE` build their source's chart under every judge ruleset, and the assist resolver classifies them by their own source (beatoraja's is LIGHT_ASSIST, That-Which-Must-Not-Be-Named's saves nothing). Replays accept the qualified battle modes, and a course's `grade_random` keeps a qualified RANDOM or S-RANDOM.
  
  Two-player play (`TWO-PLAYER`) no longer fails under beatoraja rules: LR2's BATTLE builds the chart and each player is judged with beatoraja's windows and gauges. Long-note addition (ADD LN / CN / HCN / ALL) no longer fails outside beatoraja rules; the added long notes are judged as the ruleset's own, so CN and HCN differ from LN only under beatoraja rules.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`

## 0.12.0

### Minor Changes

- 3d6ab64: Trigger every bmson layer on the judged note's input instead of playing shadowed layers as BGM. Preserve layered sound events through NONSTOP composition and expose them on timed notes.
- 88fd196: Play bmson LN end keysounds on resolved manual releases or held LN tails, and at authored tails in AUTO and AUTO SCRATCH. Preserve tail audio through seeks, replay and NONSTOP without adding judgments. NONSTOP stitch versions 1 and 2 keep an `up` slice as an ordinary judged note, so existing course replays rebuild the same note set.
- bba325e: Add a deterministic input-driven SWBGA controller and publish its active frame in `PlayerUIFramePayload.keyBoundBGA`. Handle fresh presses, timed and held lifetimes, replay frame spacing, manual seek resets and AUTO/AUTO SCRATCH visual inputs without changing judging or recording.
- fed8970: Preserve each NONSTOP stage's BGA RGB and alpha history through FIT timing and crossfades. Allocate independent ARGB definitions in the stitched chart, retain alpha zero and reset unconfigured stages to opaque white.
- 8e5d01a: Preserve SWBGA frames, image dependencies and selection windows through NONSTOP composition, including long internal bmson ids. Seed trimmed stages, apply FIT to animation and movie clocks, and expire bindings and animations at stage boundaries. Accept host-remapped selections and forward them to UI adapters without changing judging or recorded input.
- 7296a08: Bind and judge generic bmson keyboards as 1–70 normal keys on one side, preserving the declared layout through AUTO, replay parsing, fingerprinting and same-layout NONSTOP composition. Keep beat-specific conversions unavailable and diagnose incompatible generic course stages.
- 6f38a02: Preserve BGA opacity channels `0B`–`0E` when stitching NONSTOP stages, carry effective values from trimmed leading intervals, and restore opaque defaults for stages without commands. Expose independent stage histories as `NonstopStitchStage.bgaOpacity` on the stitched clock for BGA crossfades, retaining FIT/STOP timing without changing judged notes or rank inputs.
- 5577df5: Expose deterministic bmson BGA event playback driven by real judgments, ordered image alternatives and chart-time intervals. Publish active frames to hosts and rebuild exact AUTO/replay trigger history on seek without changing score, audio or replay input data. Compose NONSTOP event programs with stage-specific resources, trimmed ALWAYS phase, FIT time and stage-boundary expiry.
- 0f76f24: Add an opt-in bmson zero-total no-recovery policy shared by live play, replay simulation and course gauges. Preserve legacy replay defaults and keep affected runs out of ordinary best records and ranking comparisons.
- d05f3a8: Publish chart text on UI frames, including judgment-driven TEXT00 overrides and deterministic pause, seek, restart and reversal behavior. Keep playback open for late text cues.
  
  NONSTOP retains stage-owned text programs, including trimmed selections, per-stage TEXT00, FIT timing and empty-stage clears. Hosts pass the stitch map’s text program through `chartTextStages`.
- 130d6c6: Publish chart-authored HI-SPEED on chart-time frames and preserve accepted effective operations in replays. Pause, seek and reversal reproduce the display state without changing judgments, audio tempo or record eligibility; unsupported declarations emit diagnostics.
- cef4ece: Honor chart-authored HDX CN/HCN before filling undefined user or course modes. NONSTOP stitch version 3 preserves BMS CN/HCN through per-note types while retaining historical stitch versions for replays.
- be2109c: Preserve stage-owned effective chart options and diagnostics through NONSTOP composition, including FIT timing, trimmed initial selections, source reversal and empty-stage clears. Cut-out stage replays retain the owned display program on their local clock without scaling FIT twice.
- 5486973: Add opt-in PLAYER header execution and COUPLE without duplicating authored banks. Record effective modes, simulate each two-player side with its own gauge, and exclude two-player recordings from single-player submissions.

### Patch Changes

- b78239d: Preserve EXBMP-only filenames and BGA sub-region dependencies when stitching NONSTOP courses. Remap each stage's resource ids and asset paths, retain authored color fields and crop placement, and include dependency ids in the stage map. Resolve dependency graphs iteratively, isolate cycles and report id-space exhaustion when a referenced source cannot be allocated.
- 929d10a: Keep full bmson resource identities in playback diagnostics for samples beyond the two-character BMS key capacity.
- 15ab615: Keep effective EXWAV filenames and remap WAVCMD parameters and EXWAV definitions into separate NONSTOP stage resource slots.
- 7fbca06: Preserve each NONSTOP stage's VOLWAV and existing intrinsic slot gain in the stitched chart instead of dropping it or rounding fractional percentages.
- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.11.0

### Minor Changes

- 3f14736: Add optional full-combo eligibility to engine summaries and replay results so empty POOR combo breaks in beatoraja FIVEKEYS/PMS cannot earn FULL COMBO, PERFECT or MAX. Keep shared results, records and course lamps consistent with replay re-simulation.
- b7eaff5: Expose authoritative HCN active/damage lane state and judged-note counts in UI frames so skins can follow the existing judge across manual play, AUTO, replay, and seeks without another simulation.
- e47298e: Move Node audio playback to `@be-music/player-node-audio`, removing the engine's audio renderer and Node audio dependencies. Supply `createAudioSession: createNodeAudioSession` for Node playback; an omitted factory or an unavailable adapter now plays silently. Audio factories receive the engine's resolved chart, and hosts can supply `loadAudioSampleDurations` for active-audio diagnostics. Import PCM sinks from `@be-music/player-node-audio/audio-sink`.
- b896eb3: Align LR2beta3 mines with strict ahead-only GREAT press reach and held crossing, retire passed mines immediately, and count one POOR/BP per hit without breaking combo or adding normal judgment damage. Add optional minePoor counts to summaries and replay/course results so mine hits do not hide unjudged notes in course BP.
- 6475431: Resolve lane-option key domains from the complete play-mode table, including five-key and both nine-key encodings. Accept optional prepared channel bindings to distinguish sparse PMS layouts while excluding scratch, wheel and the other side.
- 7e0797c: Rename the That-Which-Must-Not-Be-Named ruleset identifier and its rank and gauge exports. Replays now write the new id and revision; previous identifiers are not supported or migrated.
- 3f39d5d: Allow bmson stages in intended-placement NONSTOP courses, emitting bmson IR for mixed courses with preserved slices, BGA layers, long-note modes, mine damage, per-stage judge-rank units and TOTAL units. LR2 placement stays BMS-only.
- 1c6de1e: Add course replay playback helpers to `@be-music/player-engine/replay`: `listCourseReplayStageCharts` and `matchesCourseReplayStageChart` name and match each stage's chart (SHA-256, then MD5, then chart fingerprint), and `planCourseReplayPlayback` lists the stage replays a course replay plays back, up to the first stage given up or failed, so a host can replay a whole course stage by stage.
- 19b8c1f: A single play that failed or was given up mid-way no longer records a BP that leaves out the notes it never judged: `recordPlayFromResult` and `recordPlayFromSummary` now count them, as LR2 and beatoraja do, and the course-stage variants reuse them so a stage counts them once. A mine POOR, which LR2 counts in POOR, is not taken for a judged note.
  New `abortedRecordPlayFromResult` reads what a single play given up with ESC contributes to its record (FAILED, the notes never reached in its BP, nothing when no note was judged), and new `resolveRulesetResultMissCount` gives a simulated result's BP with the same rule.
- 7b3a2d3: Random-course filters read beatoraja's `score.` and `information.` columns: `CourseChartRecord` takes a `score` row (the best record: `clear` in beatoraja's numbering, `exscore`, `combo`, `minbp`, `playcount`, `notes`) and an `information` row (`n`, `ln`, `s`, `ls`, `total`, `density`, `peakdensity`, `enddensity`, `mainbpm`), and a chart without one reads NULL in its columns as beatoraja's outer join gives. A column only one table has can go unqualified (`playcount > 0 ORDER BY playcount DESC LIMIT 10` now parses), and columns be-music has no source for (`scorelog.*`, `score.epg`, …) stay unknown columns. New `beatorajaClearType` and `createCourseChartScore` map a best record onto the `score` row. Column expressions now carry their `table`.
- 690a1db: Add the automatic judge timing, a mode `judgeTimingAutoAdjust: 'OFF' | 'BEATORAJA' | 'LR2-ON' | 'LR2-SILENT'` that runs under every judge ruleset: `BEATORAJA` is beatoraja's calibration, and LR2's ON and SILENT follow LR2 beta3: every PGREAT to BAD hit of a normal note adds its offset to a sum, and once per judging pass with more than nine hits the timing moves 1 ms by the sign of the sum; misses, empty POORs, long notes, AUTO, replays and a two-player BATTLE never adjust. Each step goes to the replay's `play.optionChanges`, and the mode to `play.options`. `@be-music/player-engine/display` exports `JudgeTimingAutoAdjust`, `JUDGE_TIMING_AUTO_ADJUST_MODES`, `resolveJudgeTimingAutoAdjust` and `isLR2JudgeTimingAutoAdjust`. A judge-combo effect marks a long note's judgment with `longNote` and a BAD carries its instant (#777).
- 8430428: Add the play options of LR2, beatoraja and AC. Each is applied in live play, recorded in the replay and applied again by replay simulation:
  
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
- e929109: Preserve each stitched NONSTOP stage’s POOR BGA display mode for the host compositor.
- 41b2948: Add LR2's RANDOM MIX draw to `@be-music/player-engine/course`: `drawLR2RandomMix` draws a course by stage count, level limits, BPM limits, a BPM range around stage 1's max BPM and a favorite level, one stage per song folder, as LR2's `WriteRandomCourse` does, with the randomness passed in so a draw is reproducible. `LR2RandomMixSettings` with `DEFAULT_LR2_RANDOM_MIX_SETTINGS`, `LR2_RANDOM_MIX_SETTING_RANGES`, `stepLR2RandomMixSetting`, `normalizeLR2RandomMixSettings` and `resolveLR2RandomMixSettings` hold the settings LR2's buttons 260-266 edit.
- b5c2d3f: A running play can seek without starting again: a `{ kind: 'seek', seconds }` input command moves an AUTO play, a replay or a manual play to another chart second, and `startAtSeconds` starts a play there as its first seek. The engine rebuilds the judge state from the chart's start (AUTO and replays judge the notes before the target again, a manual play skips them without scoring), so the score, gauge, combo and max combo match a play from the start. It restores the long notes held across the target and the sounds still ringing there through the audio session's new optional `seek` and `triggerEventAt(event, offsetSeconds)`, applies the volume changes and recorded tempo changes before it, re-bases chart time on the play clock (`TempoClock.rebase`), keeps a paused play paused, and clamps a given-up replay to its recorded end.
  The UI gets a `seek` command with a snapshot of the summary and the judgments before the target, the long notes held across it and a frame at the target. Frames carry a seek `generation` and the `clock` their chart time holds at, and the summary carries `combo` and `maxCombo`.
  A play that seeks records no replay. A course run that seeks becomes practice while keeping its stage progression and its gauge and combo carry (course stage outcomes are kept apart from replays), and a practice course exports no replay.
  `waitForStart` holds chart time and audio until a `{ kind: 'start' }` command, so a host can prepare the engine during loading and pick the seek position before the chart starts.
- b5c2d3f: `checkReplayEligibility` and `checkCourseReplayEligibility` accept every play except a fully AUTO one and a log without fingerprints, and the Scoreboard decides what it shows (#788). A single play given up with ESC is eligible (a course run still is not when it gave up on any stage but the last one played), and a play at another tempo, a course stage sent on its own or a run of an unreleased course is accepted with the reason it does not rank in `unranked` (`ReplayUnrankedReason`, `CourseReplayUnrankedReason`). `ReplayIneligibleReason` drops `aborted`, `tempo` and `course-stage`, and `CourseReplayIneligibleReason` drops `tempo` and `unreleased`.
- a3ec9b1: Add randomizeSRandomNotes as a deterministic, runtime-neutral lane helper with injected randomness. Preserve active LN destinations, use LR2 free-lane placement and beatoraja's 40 ms/oldest-lane constraints, and return resolved channels without mutating inputs.

### Patch Changes

- c221a37: Count CN and HCN tails when deriving beatoraja TOTAL and gauge recovery, including default TOTAL and HARD/EX-HARD recovery limits. Charge-note charts no longer recover up to twice as fast; live play and replay simulation share the corrected count. LR2 counting remains unchanged.
- a31686a: Use beatoraja's five-key, seven-key, PMS and keyboard gauge tables, including mode-specific borders, recovery, damage and keyboard default TOTAL. Preserve PMS's maximum of 120 in live frames while recording and simulating replay gauge results as percentages, so skins and stored results use their expected units.
- 7ee2d77: Scale beatoraja BAD windows above 100% judge rank instead of clamping them to the unscaled limits. VERY EASY and extended-rank BMS/bmson charts now judge the wider BAD range consistently in live play and replay simulation, while PMS retains its fixed BAD limits.
- 4410ba6: A tap BAD under LR2 now reuses the same press to judge the next tap on that lane at its own timing, stopping after a non-BAD or long-note head. This corrects EX score, combo, gauge and replay-derived results on dense patterns.
- c3fe7fa: Re-simulating a course replay is about five times faster: `simulateCourseReplay` no longer deep-clones each stage's whole log to swap in its carry-in, and copies only the path down to `play.course` instead (`simulateReplay` never writes to the log it reads). The course log passed in stays untouched.
- 576f83f: Course chart filters with `LIKE` evaluate faster: the ASCII case fold returns text without capitals as it is and folds ASCII-only text with `toLowerCase`, keeping the letter-by-letter fold only for text with non-ASCII characters. Matching is unchanged; the fold was about a third of `evaluateCourseChartFilter`.
- b986ef2: LR2 full combos now receive FULL COMBO before the gauge check, matching LR2 even when empty POORs or a low TOTAL leave the gauge below its clear border. Replay and local record lamp derivation use the same rule.
- ca16da9: Replay re-simulation is about 13% faster: each time advance walks the lanes as an array instead of a map iterator, skips sorting when it has fewer than two events, checks a mine's due points inline instead of through a fresh closure, and works out each mine's PGREAT reach once instead of on every advance. Results are unchanged.
- 0b1caba: The play loop no longer busy-waits: each 60 Hz tick sleeps its whole remainder in one timer (re-armed if the host fires it early) instead of sleeping 4 ms short and polling the rest with zero-delay timers. The polling kept the thread busy for the last milliseconds of every tick, about 5% of the browser's main thread on a dense chart; a JUDGE is timed by its `pressedAt` and audio is queued ahead of the write head, so nothing depended on the tick landing exactly. Inputs still wake the loop at once.
- Updated dependencies: `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.10.0

### Minor Changes

- bae00ea: Use replay terminology throughout the recording API: import from `@be-music/player-engine/replay` and use `BeMusicReplay`, `parseReplay`, `serializeReplay`, `recordReplay`, and `onReplayRecorded`. Rename judgment and course-chart types and helpers, including `JudgmentKind`, `RulesetId`, and `CourseChartRecord`. The previous names and subpath are removed; serialized records use the replay format identifiers and field names.
  
  Rename the package from `@be-music/player` to `@be-music/player-engine` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-audio-renderer@0.4.0`, `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.9.0

### Minor Changes

- dfc7a17: Provide one resolved-chart and deterministic judging pipeline for live play, replays and score verification.
  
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

- d1a5a66: The engine now tells UI runtimes about long-note holds and about the ruleset a play is judged under, so a renderer no longer has to guess them from lane presses or re-derive the judge windows.
  
  - `PlayerUiCommand` gains `long-note-start` (channel, head beat, and the `ln` / `cn` / `hcn` mode the active ruleset actually plays the note in) and `long-note-end` (channel and a `complete` / `dropped` outcome). They are pushed in autoplay, auto-scratch, and manual play, next to the existing `hold-lane-until-beat` / `release-lane` pair.
  - `PlayerOptions.onRulesetResolved` is called once before playback with a `PlayerRulesetInfo`: the ruleset id, its long-note style, and its judge window tables in µs, after the judge ruleset, the debug window override, and a replay's recorded settings were applied. Under LR2 the tables are the ones in force at the start of the chart; a later `#EXRANKxx` change is not reported.

## 0.7.0

### Minor Changes

- 31888c0: Show empty POORs in the LR2 POOR counter, as real LR2 does.
  
  `RulesetConfig` gains `emptyPoorCountsInPoorDisplay` — a presentation rule, not a scoring one. LR2 is `true`:
  OpenLR2's `ApplyJudgeNote` increments `playerstat.poor` for the empty-POOR branch and LR2 exposes no separate stat,
  so a run judged under LR2 now folds `emptyPoor` into the POOR figure its result screen, BP, and per-judge rates
  read. beatoraja shows an empty-POOR figure of its own and That-Which-Must-Not-Be-Named's counter is unmeasured, so both keep them apart.
  
  `ScoreSummary` gains `emptyPoor` and `@be-music/player-engine/core/scoring` exports `resolveDisplayedPoor`.
  `PlayerSummary` always reports the split; only the display copy folds.
- b20fc95: Drive 24 KEY SP / 48 KEY DP charts end to end — the extended lane channels are now scorable notes, not just a display-mode guess.
  
  `extractTimedNotes` / `extractPlayableNotes` accept objects on the extended lane columns (`1A..1O` / `2A..2O`, plus the matching `3X`/`4X` invisible, `5X`/`6X` long-note, and `DX`/`EX` landmine families), so they land in `summary.total`, get judged, and reach the renderer. `ChartPlayVariant` gains `'24'` / `'48'`, and `resolveSideKeySlot`, `resolveLaneChannels`, and `createLaneBindings` resolve the 24 scratch-less columns per side in ascending channel order. `resolveLr2LaneIndex` returns `-1` for these variants because LR2 skins only define the 20 That-Which-Must-Not-Be-Named lane rects — hosts fall back to their own playfield instead of squeezing 24 lanes into the 7-key table.
  
  FREE ZONE is now variant-aware. Channels `17` / `27` only get the quarter-note FREE ZONE tail on the That-Which-Must-Not-Be-Named families; under `9 KEY` and the keyboard modes they are ordinary key columns, so a tap stays a tap and a `#LNOBJ` tail is no longer shadowed by the phantom one-beat tail. The variant is taken from the new `playVariant` extraction option when the host supplies one (`preparePlaybackChartData` forwards `PlayerOptions.playVariant`), and is otherwise classified from the chart the first time a `17` / `27` object appears.
- e602330: Add `resolvePlayVariantLaneChannels` to `@be-music/player-engine/core/lane-layout`: the full lane set of a chart's play variant (5 / 7 / 9 / 10 / 14 / 24 / 48 KEY) in rendering order, whether or not the chart puts notes on every lane. 9 KEY picks the PMS layout when the chart uses `22..25` and the BME layout otherwise, and lanes in use outside the variant are kept.
- face15a: Charge empty POORs from the ruleset's own miss window, and surface the count.
  
  The engine hardcoded LR2's one-second early window for every ruleset and never reported the tally. It now reads the
  active ruleset's miss (`ms`) window — LR2's is early-only (`{0, 1 s}`), beatoraja's reaches 500 ms early and 150 ms
  late — and checks both neighbours of the press so the late side is honoured where a ruleset has one. Whether an empty
  POOR breaks the combo is the ruleset's call too: beatoraja's five-key and PMS rules say yes, LR2 and That-Which-Must-Not-Be-Named say no.
  
  `PlayerSummary` and the UI frame summary gain a required `emptyPoor` field. It is tracked apart from `poor` because an
  empty POOR consumes no note and never reaches EX-SCORE; whether a player's POOR counter displays the two summed is a
  presentation choice, and LR2's does (OpenLR2 `ApplyJudgeNote` increments `playerstat.poor` for it).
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
- e09a469: Play long notes the way the active ruleset does, and count their judgments accordingly.
  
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
- 164cad5: Select the judged note with the ruleset's own algorithm, and add LR2's multi-BAD collector.
  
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
- 265e69a: Score with the active ruleset's formula instead of an invented 200000-point curve.
  
  `summary.score` was computed from a made-up model — a 150000-point judge base plus a 50000-point combo bonus that
  capped at a combo of 10 — which matches no reference player. It now follows the ruleset:
  
  - LR2 reports its money score, `floor((4×PGREAT + 2×GREAT + GOOD) × 50000 / notes)`, capped at 200000. Purely a
    function of the judge tally: no combo term.
  - beatoraja and That-Which-Must-Not-Be-Named report EX-SCORE, which is what they display (That-Which-Must-Not-Be-Named retired its own money score in BISTROVER).
  
  `createScoreTracker` takes `{ moneyScore }`, `LR2_MONEY_SCORE_MAX` replaces `DX_SCORE_MAX`, and the invented
  combo-bonus helpers are gone. The TUI result block prints the SCORE line only for rulesets that define one, and now
  also prints the empty-POOR count.
- 02ed590: Judge with the active ruleset's signed, per-context judge windows instead of one symmetric width.
  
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

- d5a3d9b: Detonate mines the way real LR2 does: a held crossing of the judge line, or a press within PGREAT.
  
  LR2's own changelog (the 080114 mine-implementation entry) gives two detonation conditions — passing
  a mine with the key held, or pressing within the PGREAT (ピカグレ) range — and no later entry revises
  it. The previous implementation followed losak's secondary writeup and used the GOOD window
  (±40-120 ms depending on rank) for both legs. Now the press leg uses the PGREAT window (±8-21 ms)
  and the hold-through leg anchors to the crossing itself, so a held mine can no longer slip through
  undetonated between two frame ticks when the window is narrower than the tick interval.
  `goodWindowReachUs` is renamed to `pgreatWindowReachUs` accordingly.
- 465ea3b: Shorten the default POOR / miss BGA display window from 2000 ms to 500 ms, matching real LR2.
  
  LR2 ships `<poorbga>500</poorbga>` in its `config.xml` and its changelog documents 500 ms as the
  miss-BGA default, so the previous 2-second window held the miss layer four times longer than LR2.
  `DEFAULT_POOR_BGA_DISPLAY_SECONDS` is shared by the TUI compositor and the web LR2 scene, so both
  runtimes pick up the corrected timing.
- 50f4067: Cap every inner judge window at the BAD gate under the That-Which-Must-Not-Be-Named ruleset. Classification walks PGREAT → GREAT → GOOD → BAD in order, so the uncapped GOOD window (116.67 ms) swallowed every press a `judgeWindowMs` debug override below it was meant to reject — a 50 ms override left the effective window at 116.67 ms. LR2 and beatoraja already capped; all three now share one code path.
  
  Resolve each note's miss deadline from the judge rank in force at that note's own time instead of the live window. The LR2 BAD gate is rank-invariant, so this is behaviour-neutral today; it stops a rank change from retroactively moving the deadline of already-passed notes once a ruleset whose BAD width scales with judgerank is wired in.
- af6e92b: Move the LR2 / beatoraja / That-Which-Must-Not-Be-Named ruleset tables out of the play-log simulator into a shared `src/ruleset/` module so the live engine and the simulator can resolve behaviour from one source of truth. The tables now take a neutral `RulesetChartFacts` record instead of reading a `PlaylogChart` directly, and each caller supplies an adapter — `rulesetChartFactsFromPlaylog` for recorded plays. `@be-music/player-engine/playlog` re-exports the ruleset surface unchanged, so this is behaviour-neutral for consumers.
- Updated dependencies: `@be-music/chart-model@0.4.0`, `@be-music/chart-audio-renderer@0.2.4`, `@be-music/chart-parser@0.2.4`

## 0.6.0

### Minor Changes

- fcba631: Add the `@be-music/player-engine/playlog` subpath: a play-history ("playlog") format that records the resolved chart, the raw key press/release stream, and the play settings as an input replay, plus LR2 / beatoraja / That-Which-Must-Not-Be-Named ruleset simulators (`simulatePlaylog`) that re-derive judgments, EX-SCORE, max combo, money score, and groove gauge from the same recorded inputs.

  New `PlayerOptions.onPlaylogRecorded` / `PlayerOptions.recordPlaylog` enable engine-side recording for both `manualPlay` and `autoPlay` (including ESC-aborted runs), and `PlayerOptions.replayInputs` re-drives a recorded input stream deterministically for replay playback (live lane input is ignored while a replay is active). `PlayerOptions.judgeRuleset` switches the live judge windows between LR2 (default), beatoraja, and That-Which-Must-Not-Be-Named — recorded as `play.judgeRuleset` so replays re-apply the same windows — and the playlog stamps the source chart file's SHA-256 (`chart.sha256`) when the host supplies one. `ScoreTracker` now latches `maxCombo`, `resolveJudgeRankPercent` exposes the chart's initial judgerank percent, and the landmine gauge-damage rule moved to the shared `core/landmine.ts` helper.

### Patch Changes

- Bump the `node-web-audio-api` runtime dependency from `2.0.0` to `2.2.0`.

## 0.5.0

### Minor Changes

- 625fb70: HARD / EASY / DEATH gauges now follow the LR2 tables (beatoraja GaugeProperty HARD_LR2 / EASY_LR2 / HAZARD_LR2): HARD recovers +0.1/+0.1/+0.05 with damage scaled by the #TOTAL multiplier table and softened ×0.6 under 30%; EASY damages -3.2/-4.8/-1.6 and clears at 80%; DEATH drains -10 on an empty POOR instead of dying and recovers +0.15/+0.06. Survival gauges collapse to 0% (FAILED, no recovery) below 2%, and raw deltas such as mine damage bypass the guts/TOTAL modifiers.
- 7610ac7: Judge windows are now the measured LR2 tables instead of That-Which-Must-Not-Be-Named-baseline linear scaling: #RANK 0/1/2/3 map to ±8/±15/±18/±21ms PGREAT (±24/±30/±40/±60 GREAT, ±40/±60/±100/±120 GOOD), #RANK 4 is treated as NORMAL, the BAD gate is fixed at ±200ms for every rank, and #DEFEXRANK / #EXRANKxx / bmson judge_rank interpolate piecewise-linearly between the rank anchors (lr2oraja JudgeWindowRule.LR2 model) without ever exceeding the BAD gate.
- 6f63485: Mines now follow the LR2 detonation model: a mine explodes while its lane's key is ON and the mine is within the GOOD window of the judge line — covering both presses with a mine in range and holding through a passing mine; a mine passing with the key up is harmless. Explosions only drain the gauge (raw base36 value as the damage percent, matching LR2 / beatoraja, instead of the nanasi value/2 rule) and play #WAV00 — no BAD verdict, no combo break, and mines no longer swallow presses aimed at nearby notes. Mine damage bypasses the HARD guts softening and #TOTAL multiplier; ZZ instantly fails survival gauges.

### Patch Changes

- a063a01: Honour beatoraja bmson long-note type extensions (`info.ln_type` and per-note `t`: 1 LN / 2 CN / 3 HCN; per-note `t` wins). Charts that specify neither now default to LN (no tail release judgment, matching the LR2-aligned BMS default) instead of always being treated as CN.
- bbb99c4: Empty POORs (空 POOR) now follow the LR2 trigger condition: a phantom press charges only when a note on the same lane lies within the next 1 second (early side only, fixed window). Presses after a note or on lanes with no upcoming note are harmless keysound presses — previously every phantom press drained the gauge regardless of note proximity.
- ab4e82d: Bump the `node-web-audio-api` runtime dependency from 1.0.9 to 2.0.0 (semver-major). The Node audio sink now runs on the 2.x WebAudio backend with no change to the player's public API.
- 2184497: Load `node-web-audio-api` through the SEA-aware optional-module loader. In a single executable application the bare-specifier import always fails, which permanently disabled audio playback; the player can now pick the module up from a `node_modules` directory next to the executable (or the working directory) before falling back to silent playback.
- 0188031: Missing, undefined, or undecodable `#WAVxx` references are now silent by default, matching LR2 / beatoraja. The synthesized sine fallback tone is opt-in via `PlayerOptions.missingSampleToneSeconds`.
- cf83cbc: Fix four spec-compliance deviations found by the BMS spec audit:

  - HARD / DEATH gauges now report FAILED when they bottom out at 0 % (previously `isGrooveGaugeCleared` treated 0 % as cleared).
  - Dynamic `#EXRANKxx` (channel `A0`) values now go through the same `RANK 2 = 100` unit conversion as `#DEFEXRANK`, so `#EXRANK 100` restores exactly the NORMAL judgment width instead of widening it by 4/3.
  - bmson `key_channels[].notes[].damage` is now applied as the mine's gauge damage, taking precedence over the BMS `value / 2` rule.
  - `#SPEEDxx` now holds the first keyframe's value before its beat (Bemuse reference semantics) instead of ramping linearly from 1.0.

- Updated dependencies: `@be-music/chart-parser@0.2.3`, `@be-music/chart-source@0.2.2`, `@be-music/chart-audio-renderer@0.2.3`, `@be-music/shared-utils@0.3.0`, `@be-music/chart-model@0.3.2`

## 0.4.3

### Patch Changes

- 4f07cfa: Align the manual-play empty-press lane keysound fallback with LR2 / beatoraja.

  - Invisible `3x` / `4x` objects now always update a lane's current keysound during manual play, decoupled from the show-invisible debug overlay, so audio semantics no longer depend on rendering settings.
  - An empty press falls back to the latest same-lane visible/invisible keysound whose early-BAD window has already opened, instead of sounding the next pending note before its judgment window opens.

## 0.4.2

### Patch Changes

- 63e7f81: Drop the engine's bespoke `delayImmediate` cooperative-yield helper and route the sub-8 ms tail-spin through a dedicated `input-wakeup` primitive instead. The previous `setImmediate` / `queueMicrotask` fallback path kept appending continuations to the microtask queue when no input arrived, which dragged the loop's resident heap upward over a long session (visible as creeping `playback-state` RSS growth during multi-song TUI runs). The new wakeup module suspends on the input signal directly so an idle tail-spin holds no closures.

## 0.4.1

### Patch Changes

- 5b3f2f6: Two hot-loop optimisations:

  - `core/engine.ts`: hoist `resolveBmsBase(resolvedJson)` and `resolvedJson.resources.wav` out of the autoplay tick into local constants. Both fields are immutable from the autoplay entry point on, but were re-walked dozens of times per second (LN body, every triggered sample, mine resolution).
  - `judging.ts`: `lowerBoundBySeconds` now binary-searches `startIndex` when the caller declares `sortedBySeconds: true` and doesn't supply an explicit `startIndex`. Drops the per-call prefix scan from O(N) to O(log N) once the judge window opens deep into the chart.

- Updated dependencies: `@be-music/shared-utils@0.2.1`, `@be-music/chart-audio-renderer@0.2.2`, `@be-music/chart-source@0.2.1`, `@be-music/chart-parser@0.2.2`, `@be-music/chart-model@0.3.1`

## 0.4.0

### Minor Changes

- 09f8a2b: Add optional `PlayerOptions.playVariant` (`'5' | '7' | '9' | '10' | '14' | '24'`) so the host can pin the engine's lane mode. BME-format POPN-9 charts can now mount with the correct `f / v / g / b` bindings instead of falling back to 7-key SP.

  The player summary's `gauge` block now exposes the gauge `type` so consumers can label the clear lamp without inferring from the threshold (EASY 60 vs DEATH 0+ε collide). Long-note handling is aligned with upstream beatoraja: silent mid-hold mines, HCN gauge gain, and drain rate.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.3.0`, `@be-music/chart-audio-renderer@0.2.1`, `@be-music/chart-parser@0.2.1`

## 0.3.1

### Patch Changes

- 60df93c: The manual LN-head path now emits `hold-lane-until-beat` for every LN start (mode 1 / 2 / 3), and `finalizeActiveLongNote` fires the matching `release-lane` at every manual LN resolution (early release, mode-1 grace expiry, or end-beat). Hosts that key LN-hold effects off those commands — previously they only arrived on the autoplay path — can now show sustain glow for a held LN and fade it at the tail.

## 0.3.0

### Minor Changes

- a74533c: Add `PlayerOptions.preparedChart` so the host can hand the engine a pre-built `PreparedPlaybackChartData`. When provided, `autoPlay` / `manualPlay` use it verbatim and skip the internal prepare pass; hosts that omit the option keep the prior behavior.

  Re-export `preparePlaybackChartData` and the `PreparedPlaybackChartData` type from the package root. `PlayerStateSignals` gains `drainPendingJudgeCombos()` so hosts can fan out per-judge effects for simultaneously-judged notes; the legacy `getJudgeCombo()` latch still returns the most recent state for HUD readout.

## 0.2.0

### Minor Changes

- 2e34f19: Honour the chart's `#BASE 62` object-ID base when resolving WAV / BMP slot IDs at playback time, so `#WAVaA` and `#WAVAA` map to distinct samples. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

- 2e34f19: Engine-side gameplay improvements:

  - Landmine notes apply the chart-encoded damage value (default 4) on a manual mine hit and play `#WAV00` as the explosion sample.
  - Empty POORs (空 POOR) fire the LR2-compatible phantom-press verdict when the player presses a lane key with no note in window — drain the gauge without breaking combo or scoring, and trigger the POOR BGA swap window.
  - Opt-in Lanczos resampling for `#STAGEFILE` / `#BANNER` / `#BACKBMP` so high-res chart graphics down-scale cleanly to skin slot sizes.

- 2e34f19: Split the CLI / TUI frontend out of `@be-music/player-engine` into `@be-music/player-terminal`.

  `@be-music/player-engine` is now a pure playback-engine library: gameplay loop, scoring, lane layout, BGA timeline, signals, and the audio sink. New subpath exports land under `core/` (`bga-timeline`, `lane-layout`, `ui-options`) plus top-level `audio-sink`, `image-resize-algorithm`, `state-signals`, and `utils`. The `bms-player` bin and the Node-only dependencies (`libav.js`, `fast-bmp`, `fast-png`, `jpeg-js`) move to `@be-music/player-terminal`.

- e0ac739: Open the engine to host-supplied runtimes so the browser player can share judging, gauging, scoring, and chart-finish semantics with the TUI.

  - `PlayerOptions.createAudioSession` — host-supplied audio backend; defaults to the bundled Node sink when omitted.
  - `PlayerOptions.createInputRuntime` / `createUiRuntime` — host-supplied DOM / runtime adapters.
  - `PlayerInputCommand.pressedAt` — wall-clock-ms timestamp on `lane-input` and `kitty-state` so the engine judges against the physical press time, not its drain time (removes up to ~16 ms of late-bias; `worker_threads`-safe via `performance.timeOrigin + performance.now()`).
  - Event-driven drain (`createInputWakeUp`) cuts the inter-tick sleep short on input arrival.
  - The engine module no longer imports from `node:path` / `node:timers/promises`; `createNodeAudioSink` is loaded lazily only when no `createAudioSession` factory is supplied, so browser bundles can import the engine as-is.

### Patch Changes

- 2e34f19: Resume cleanly after a `Space` pause that overlaps a `#STOP` segment. Previously the playhead froze for the rest of the stop's duration on resume because the stop-clock baseline wasn't rolled forward across the pause.
- Updated dependencies: `@be-music/chart-parser@0.2.0`, `@be-music/chart-model@0.2.0`, `@be-music/chart-audio-renderer@0.2.0`, `@be-music/chart-source@0.2.0`, `@be-music/shared-utils@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-audio-renderer@0.1.0`, `@be-music/chart-model@0.1.0`, `@be-music/chart-source@0.1.0`, `@be-music/chart-parser@0.1.0`, `@be-music/shared-utils@0.1.0`
