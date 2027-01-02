# @be-music/player-scene-model

## 0.15.0

### Minor Changes

- aeafcc6: List the Registry's category first at the root of the built-in select screen and name it Be-Music Registry. Add `chartGroupFolders`, which groups charts by title, artist, genre and BPM, and `LibraryFolder.readWhole`, which has `browseWantsMore` ask for the rest of an open folder wherever its cursor is.
  
  List the charts of the Registry's newest releases that have no record in a folder of their own. The newest releases now come first in Be-Music Registry and the Packages after the host's views, and `LibraryCategorySources.explore.events` lists a folder of events last.
  
  A search of several words that no chart holds as typed now finds the charts that hold every word, in any order and in different fields: `roop colorbar` finds the title `colorbar` by the artist `roop`. The whole text used to have to be in one field.
  
  The search also reads a chart's sub-artist: `#SUBARTIST`, else `#MAKER`, or a bmson chart's `subartists`.

## 0.14.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.22.1`

## 0.14.0

### Minor Changes

- 9d84cc4: Library now lists All tracks and folders grouped by title, artist, genre and initial BPM. Hosts can customize the folder names through `LibraryCategoryLabels.groups`.
- df365cc: The `empty-poor` play event is gone, and `playEventFromUICommand` answers `note-passed` alone: the engine publishes a judgment for every empty POOR and miss, which already samples the gauge graph, so a miss was sampled twice in a live play and once after a seek.
- 6dd1ce6: Keep everything a NONSTOP run's stitched play says of itself on the run's result. The new `playResultFromNonstopRun` starts from the play's `PlayResult` and replaces only what the course decides: the lamp and the verdict, the BP, the course's name, the stages reached and the trophy. `playResultFromCourseRun` built the result from the course log again and left out the result flip, the judgment of each note, the judge windows and the length of the play; it now reads a NONSTOP run from its log alone.
- a3743cc: `RECORD_CATEGORY_LAMPS` is gone. The Records category lists its folders in the order of `CLEAR_LAMPS` of `@be-music/player-engine/ruleset`, which it repeated.
- 8c783ac: Add `readRecordedPlayOptions`, which gives the play options of a replay from the fields that hold them and from `play.options`. `captureReplayView` also takes `bpmGuide`, which a replay now records in its view.
- 9f68aee: `playResultFromPlayState` takes the replay a play played back as `playedReplay`, in place of the `fromReplay` flag, and limits the lamp by the options that replay recorded. The flag alone left out the assist limit, so an assisted play's replay showed a better lamp than the play. The result still carries `fromReplay`, and no `replay` of its own.
- c48b12e: Say what follows from a play once, on its result: `PlayResult` always carries `lamp`, `missCount` (the BP), `finalGauge` (the gauge on its own scale), `assisted`, `savesScore` and `battleMode`, for a single play, a course stage, a course and a NONSTOP run. Skins worked these out again from the counts, the gauge and the replay, and came to different answers for an assisted play, a replay played back, a chart with `#CONDITIONAL` blocks and a 9 KEY gauge.
- 50c9a44: Stored option values are read only as they are written now: `resolvePlayOptionValue` and `isRandomModeChoice` no longer accept `lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM` or `dx:S-RANDOM`, nor a boolean for the automatic judge timing.

### Patch Changes

- 53a798e: The result of a course run under LR2 shows its empty POORs in the POOR count, as the result of a single play does. A course with 2 POORs and 5 empty POORs read 7 on its stages' results together and 2 on the course's. The run's own count stays beside it as `judgedPoor`.
  
  `gaugePercent` keeps a whole gauge whole. A gauge of 29, 57 or 58 came out a hair below itself, so an LR2 skin showed 58 % as 56.
- 740ef11: Read the chart options of a replay with the engine's `readRecordedChartModifiers`, which prepares the chart of a replay too, so the options shown for a recorded play are those its chart was built with.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/player-engine@0.22.0`, `@be-music/shared-utils@0.10.0`

## 0.13.0

### Minor Changes

- 2123b5b: Add `resolveACCoverLength` and `resolveACGreenNumber`: AC's white number (a cover's height on 0–999, rounded up) and green number (tenths of a 60 fps frame, rounded up, 0–9999), as masaoblue measured them on AC 32.
- ab02cc7: Add `LibraryCourse.registryReleases` and `canStartCourse`: a course whose missing stages the Be-Music Registry delivers can start, and a select screen greys out only a course for which `canStartCourse` is `false`.
- 7608e3f: Add `LibraryChart.availability` and `canStartChart`: a chart that is not a file at hand says whether it can be played (`online`, `trial`, `candidates`, `looking`, `unresolved`, `unavailable` or `unsupported`), and only a chart at hand, an `online` one or a `trial` starts a play. `LibraryChart.unavailableReason` says why an `unavailable` chart is, and tells a missing connection (`offline`) from a release that was withdrawn. `startSystemSound` plays the cancel cue for a chart that cannot start, and none for one whose releases the host shows.
  
  While charts need a connection the player does not have, the library, its levels, favorites, records and sources list the charts at hand first, each group in the sort picked. Recent, difficulty tables, search results and the sorts by the Scoreboard's records keep their order.
- c8651fd: Give a course run's result what a result skin shows of a play:
  
  - `PlayResult.courseRun.missCount` is the BP the run was summed with. It counts the notes of the stages the run never reached, and the summed judgments alone cannot tell a mine hit or the branches of a `#CONDITIONAL` chart apart.
  - `PlayResult.earlyLate` adds up the early and late judgments of the stages (`CourseStageHistory.earlyLate`). A course result had none, so a beatoraja skin showed 0 for each of them.
  - `PlayResult.judgeTimings` holds the timed judgments of the stages, and `courseRun.playedNotes` the notes of the stages they are of, so a skin can show the timing of the whole course.
  - With the new `lastStageSong` option of `playResultFromCourseRun`, the result shows the song of the stage last played under the course's name, its own subtitle included, as beatoraja's course result does. Without it the song stays the first stage's, with the stages reached as the subtitle.
- 071bc57: Name the ruleset DX Mode by its new id `dx`: BATTLE is the option value `dx:BATTLE`, and course results report `dx`.
- ca961f7: Describe more kinds of folder bars with `LibraryFolder`:
  
  - `folders` makes a folder of folders: the select screen lists its folder bars, opens them as it opens a root folder, and restores a browse path through them. One among a library's course folders takes the place of the chart folder of its label.
  - `kind` also takes `artist`, `team` and `package`, for a folder that lists the releases of a Registry Artist, Team or Package, so a select screen can tell them apart.
  - `count` (`LibraryFolderCount`) says how many charts a folder lists and how many can be played, for a folder that also lists charts the library lacks, as a difficulty table does.
  - `descendantCharts` holds every chart below a tree of folders, so that listing and searching a category need not open the folders inside it.
- fe1f4c7: Add `countFolderLamps`, which counts a folder's charts by the player's best clear lamp and tells all it lists from the ones that can be played, and `isPlayableListing`, whether a listed chart can be played.
- 50a76a9: `createHiSpeedState`, `snapHiSpeed` and `stepPlayerHiSpeed` take an optional fastest hi-speed in place of `HISPEED_MAX`.
- 4edadee: Export the engine's `countJudgmentTotals`, the one count of the notes judged, the notes missed, the combo breaks and the BP behind every screen: the first three leave out the empty POORs and the mine hits, and the BP includes them. `DisplayedScore` is a score with the POOR to show beside its counts (`shownPoor`), which includes the empty POORs under LR2.
  
  Read a play that hit every note as a full combo when it also hit mines under LR2. The mine hits count in the POORs, and the max combo then fell back to the last combo published. On a chart with `#CONDITIONAL` blocks, whose branches may hold more or fewer notes than the chart, the max combo of a full combo is the notes the play hit.
  
  Give the second player's result of a two-player play its own `judgedPoor` and mine hits, as the first player's has.
- 45b01fd: Add the rules for the sounds a KaleidBeat chart brings for the screens around its play: `resolveChartSystemSoundPaths` reads `#DECIDEFILE`, `#PLAYSTOPFILE`, the result sound headers and `#SONGSOUNDMODE`; `resolveChartResultSound` picks the result sound (first play, then the verdict's, then the generic one); `replacesThemeSystemSound` and `layerChartSystemSound` say whether a chart's sound replaces the theme's or plays with it; `hasChartSystemSounds` says whether a chart brings any.
- 234636a: Filter the song list by more key counts: `resolvePlayOptionValue` accepts the 24-key and 48-key filters and those of generic keyboards, up to the chart model's limit. `BUILT_IN_KEYS_FILTER_CYCLE` and `SUPPORTED_KEYS_FILTERS` list them, and LR2's cycle stays as it is. BMS charts that declare `#4K`, `#6K` or `#8K` are listed under that key count.
- 021b069: Add `LaneCoverTransition` and `LANE_COVER_TRANSITION_MS` (100 ms): the lane covers as drawn, sliding to each new SUDDEN+, HIDDEN+ and LIFT setting with the hi-speed scroll's ease instead of jumping.
- 13eac34: Add `buildLibraryCategories`, which lists a library by category (`LIBRARY_CATEGORIES`) for the built-in select screen. The host gives what only it knows through `LibraryCategorySources` and the names through `LibraryCategoryLabels` (`DEFAULT_LIBRARY_CATEGORY_LABELS` in English); a category with nothing to list is left out. The categories are:
  
  - Library: every chart of the library.
  - Favorites: the charts, the music (`chartMusicKey`) and the fixed courses marked.
  - Recent: the charts played lately, the charts added lately with the newest first (`addedAtByChart`), and the courses played lately (`recentCourses`). A chart the player can no longer reach is listed by the row standing for it (`recentPlays`) instead of being dropped.
  - Challenges: the charts on which a rival passed the player (`overtaken`), then the charts whose best record is just short of the next DJ rank or a FULL COMBO, the nearest first (`nearGoalFolder`, `nearGoalOf`), with any the host adds (`near`), then the library's charts nobody achieved yet (`unachieved`).
  - Rivals: one folder per rival, as the host gives them (`rivals`). Its charts stay out of the library.
  - Level (`levelFolders`), Difficulty tables and Courses.
  - Records: a folder per clear lamp (`recordFolders`, `RECORD_CATEGORY_LAMPS`), with the charts played from outside the library under their lamps (NO PLAY lists the library's alone), and the charts of each Package by lamp and level with how many of them were played.
  - Added from: the Packages, the creators and the sources the charts came from.
  - Discover the Registry: what the Be-Music Registry offers to try (`explore`), whose charts stay out of the library, its levels and searches.
  
  Favorites and Recent list charts outside the library too: those of the rivals and of the Registry's offer, and those the host keeps for them (`kept`).
  
  What a `Library` and its folders can say for it:
  
  - A `Library` can list its own `rootFolders` unsorted and search the whole library from any folder (`searchWholeLibrary`).
  - A folder can say something of each of its charts (`chartNotes`, the `note` of a chart entry) and that it has nothing to list (`emptyLabel`), and keep its own order (`ordered`).
  - A folder can be listed while it is read (`loading`, with a loading bar after its entries) and be read in parts: `browseWantsMore` names the next part (`moreId`) as the cursor nears the end of its list.
  
  `BrowseState.folderFilter` (`FolderFilter`, set by the `folder-filter` command) narrows the open folder by text, source, whether a chart can be played, the recorded clear lamp and DJ level, and inclusive ranges of the level (fractions included), the initial BPM and the note count. It looks at the entries read so far and holds back the reading of further parts until it is cleared. `browseHiddenOfflineCount` counts the matching charts it hides because they need a connection.
  
  `restoreBrowse` finds more places again:
  
  - When the saved folders are not there, it opens the same folder where the tree lists it now (`locateLibraryFolder`) and finds the focused chart where the library lists it (`locateLibraryEntry`), also when the snapshot asks to `locate` it. In Records it returns to the same chart when a result moved it to another lamp's folder.
  - A `BrowseSnapshot` can carry the folder filter (`folderFilter`), the positions of other key filters (`keyPositions`) and of folders visited lately (`folderPositions`), the sort chosen in each folder (`folderSorts`), and a second key for its bar (`otherFocusKey`), for a chart that one screen lists as loaded and another as the Registry's row.
  
  A browse state can keep the order of the visible entries while a catalog is refreshed (`retainedOrder`). Sorting, filtering or leaving the folder clears it.
- 6a4c7e6: Keep the time a judgment takes the same however long the play is: the gauge, score and timing histories of a play state were copied whole at every judgment, and grow in storage the states share instead. Seeking a play rebuilds its judgments, timings and early / late counts faster too.
  
  `PlayState` types its histories as `PlayHistory` (`length`, `at`, `slice`, iteration) instead of arrays. `playHistoryArray` gives one as an array, and `skinPlayState` gives a state with arrays for skins (`SkinPlayState`).
- 3e6ed59: Add `resolveListedChart`, which gives a library chart as a song list shows it before any `#RANDOM` draw, resolved once per chart. The play variant and key mode of a library chart count the lanes used only in the `#DEFAULT` branches of KaleidBeat `#CONDITIONAL` blocks, so a 7 KEY chart of that kind is not listed as 5 KEY.
- a6a5605: Add the Long Note Override to the play options (`longNoteOverride`) and its choices.
- 8f4b614: Add the `openingMeasure` play option: `lr2` (default) plays a chart with a note at its very start one measure later, and `OFF` starts the play with the chart.
- bab514c: Add `PLAY_OPTION_ROLES`, `PlayOptionRoles`, `PlayOptionRole` and `PlayOptionOf`: every play option says whether it shapes what is played, how it is judged, what is drawn, a PRACTICE start or the list. `ARRANGEMENT_PLAY_OPTIONS` lists the ones a repeated arrangement restores. An option added to `PlayOptions` does not compile without a role.
- 171fa86: Add the `playSide` play option (`'1P'` by default, or `'2P'`): the side a 5 / 7 KEY single-play chart is played on.
- 7f2d535: Fix the play time of a result at a tempo other than 1: `PlayResult.playSeconds` held chart time, so a play at 0.5x reported half the time it took. `playResultFromPlayState` requires the tempo the play ran at (`PlayResultFacts.tempo`, in place of the optional `playSeconds`), and the new `PlayResult.playLengthSeconds` gives how long the whole chart takes at it.
- 63e5d98: Follow beatoraja's 9 KEY rule, which charges a note one miss at most: a BAD that leaves its note (`keepsNote`) breaks the combo without adding to the notes judged, and the `note-passed` event, or a seek's `passedNotes`, adds the note once it goes by (`PlayPassedNote`). Course results keep the run's `judgedNotes`.
- e030394: `PlayResult` can carry the options a play ended with (`playOptions`), the target it paced against (`target`) and whether the play skin flips the result (`flipResult`), and `CourseStageHistory` keeps each stage's options, so a result skin can show them.
  
  `PlayState` and `PlayResult` list the judgment of every note, the autoplayed ones included (`judgments`), and `PlayResult` carries the key lanes' judge windows (`judgeWindows`), for a graph of a play's judgments over the chart and of its timings.
  
  `ChartRanking` describes a chart's internet ranking and the rival to compare with (`OFFLINE_RANKING` without one), `LibraryChart.addedAtMs` says when a chart entered the library, and `resolveCourseRunScore` adds up a course run's displayed score.
  
  `REPLAY_AUTO_SAVE_RULES` lists the save rules a replay slot can follow, beatoraja's and LR2's (`lr2:clear`, `lr2:full-combo`), and `scoreTargetLabel` names a score target with its rate.
- 5ede2e9: Add `PlayResult.scrollModifier`, the scroll modifier a play or a replay played back ran with, and `PlayResult.scrollModifierTimeline`, the SCROLL values a play with scroll ADD or SOFTLANDING drew, so a result screen can plot the BPM and the chart as the play ran them. `playResultFromPlayState` takes both as facts. `joinCourseStageHistories` and `playResultFromCourseRun` keep those of the stage last played, and a NONSTOP run those of its stitched play.
- d884df9: Add beatoraja's rival score targets (`RIVAL_RANK_1` to `3`, `RIVAL_NEXT_1` to `3`, `RIVAL_1` to `3`) to `SCORE_TARGET_IDS`, with `resolveRivalTargetEXScore`, which picks the score among the rivals' bests and the player's own as `RivalTargetProperty` does, and `resolveRivalIndexTargetEXScore`, which reads the n-th rival of the player's own order for `RIVAL_<n>`. `RankingScoreTarget` gains `board` (`'ranking'` or `'rivals'`) to say which list a target reads, and the kind `'INDEX'` for `RIVAL_<n>`.
- f44ed5a: `BrowseSort` has three sorts by the Be-Music Scoreboard's records, `RIVAL_DIFF`, `RANK` and `CLEAR_RATE` (`SCOREBOARD_SORTS`, `isScoreboardSort`, `SCOREBOARD_SORT_LIMIT`). The host gives a folder's order through `Library.folderOrder`, keyed by `libraryFolderKey` and applied by `sortEntriesByKeys`; until then the library's order stays. `SORT_CYCLE` keeps LR2's four.
- 916d915: `Library.searchSections` lists a text search's results past the library's on the built-in screen, each part under a heading bar (`LibraryFolder.kind` `section`): the matches in the registered sources and difficulty tables, the charts outside the library played lately, then the Be-Music Registry's results, or a bar saying its search runs, failed or found nothing. `buildLibrarySearchSections` builds them from the category sources, which take the Registry's search as `registrySearch`. `browseWantsMore` names the next page of the search as the cursor nears the end of its results, and the results found so far stay when a later page fails.

### Patch Changes

- 1077263: The song list finds the key mode of a BMS chart faster: a chart without a bmson `mode_hint` skips the lookup of one.
- 0b88b4a: Add the optional `LibraryChart.catalogStats`: the note count, the duration and the BPM a catalog gives for a chart, which are known before the chart is read. A missing field is unknown.
- 05c4961: Leave the JUDGERANK of a PRACTICE play out of `resolvePracticeSelection` under plugout, whose judge windows do not read it.
- 97db6b4: Sort charts with missing metadata last: one without an artist, a genre or a BPM came first. Sorting and filtering read the same level, BPM and note count, the catalog's for a chart that is not read yet.
- 7b51fa0: Fix `restoreBrowse` when several folders share a name: it opened the first of them. It restores the selected chart or course in the folder that lists it, and keeps the parent cursor on that folder.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/player-engine@0.21.0`, `@be-music/shared-utils@0.9.0`

## 0.12.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.20.0`

## 0.12.0

### Minor Changes

- 9b90db6: Add the `judgeTargetDiff` play option (off by default, live during a play): the built-in skins show the EX score's difference from the score target beside the judgment, on its own apart from `judgeDetail`.

## 0.11.0

### Minor Changes

- 298fca1: Expose optional library metadata so select skins can distinguish Bemuse server folders and difficulty-table folders from other folders.

### Patch Changes

- d7c9f6a: Fix the LIFT keys jumping to the kept height: raising a LIFT that is off now starts from the judgement line, where it shows, instead of from the 0.1 it keeps while off, and lowering it while off does nothing.
- 93be62b: Keep registered Bemuse server folders in the library while their charts load. Unavailable folders can be focused but cannot be opened.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`

## 0.10.0

### Minor Changes

- 6587aa7: The `gauge1P` and `gauge2P` play options now take a source-qualified gauge pick (`lr2:HARD`, `beatoraja:EX-HARD`) besides a bare gauge type. `keepGaugePick` is the ruleset-change rule: a qualified pick stays, and a bare one the new ruleset lacks returns to GROOVE. `cyclePlayOptionValue` steps on from a qualified pick's gauge type, and `formatGaugeLabel` labels it by that type.
- 85b23e9: Play options gain `crazyJudge` (nanasigroove's GOOD2BAD / GREAT2BAD), `crazyHellJudge` (HELLJUDGE) and `crazyAddMine` (ADDMINE), kept apart from the other sources' options because none plays as they do. `crazyAddMine` replaces the mine option while it is on, which stays beatoraja's (`PlayerMineModifier`).
- f810c7d: Add the `crazyNotes` play option (`CrazyNotesOption`: OFF, DOUBLE, COPY or DBLCOPY) for nanasigroove's NOTES conversion.
- 66d9c26: The lane option type `RandomMode` gains `RANDOM+`, nanasigroove's RANDOM+, which only a chart's `774:RANDOM_RANDOM+` selects; it is never offered to the player.
- 54b7ba7: Add the `practiceCarriedLongNotes` play option (on by default), passed to the engine as `PracticeSelection.carriedLongNotes`: a PRACTICE play keeps a long note held into its bars from before them.
- 466992b: `PlayOptions.practiceGauge` takes a source-qualified PRACTICE gauge (`beatoraja:ASSIST-EASY`), which `resolvePracticeSelection` passes on with beatoraja's GAUGE CATEGORY for a beatoraja gauge and `keepPracticeGauge` keeps across a ruleset change. `practiceGaugeSource` names the source a pick plays on.
- 7beff90: Add the `practiceRestBefore` and `practiceRestAfter` play options (0 to 8 bars, 1 by default) and pass them on as `PracticeSelection.restBarsBefore` and `restBarsAfter`.
- 5f998f2: `PlayOptions` gains `windowHold`, beatoraja's WINDOW HOLD (default off).

### Patch Changes

- 44c1cd2: The result lamp of a play on another source's gauge than the judge ruleset's own follows that source, so a clear on LR2's DEATH under beatoraja judging is no longer read as an EX-HARD clear.
- c834489: Add validated per-side play settings for the LR2 scratch-inclusive lane options.
- 7bd8135: Read an LRX chart's play variant from its `lanetype`, as the engine does.
- 1b15a39: Speed up the gauge and PRACTICE option helpers (`formatGaugeLabel`, `keepPracticeGauge`, `cyclePlayOptionValue`, `resolvePracticeSelection`): a bare gauge pick no longer goes through the source-qualified split, and the PRACTICE selection is built without spreads.
- 8629029: `playResultFromCourseRun` shows a plugout course run's result with plugout's 100,000-point score, as a plugout stage's result does.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.9.0

### Minor Changes

- 5f343fc: Add the play options for the LR2 mania options, the AC and beatoraja display options, score targets and GUIDE SE.
  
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
  - The lane options offer RANDOM once instead of once per source, and S-RANDOM as LR2's (which AC shares) and beatoraja's; the LR2 RANDOM button cycle steps the shared RANDOM. Settings and replays holding `lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM` or `dx:S-RANDOM` still validate and read as RANDOM and `lr2:S-RANDOM`.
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

- e7926a5: Take the PRACTICE range from the bars picked, and list charts under an estimated difficulty.
  
  - PRACTICE's range now comes from the bars picked on the chart's score rather than from the play options: `PlayOptions` no longer has `practiceStartMs` / `practiceEndMs`, and `resolvePracticeSelection(options, ruleset, range?)` takes the range (`PracticeRange`, chart milliseconds) as its own argument, the whole chart without one. The range picker helpers (`resolvePracticeRangeChart`, `binPracticeNoteDensity`, `practiceTimeToX`, `practiceXToTime`, `findPracticeMeasureAt`, `resolveShownPracticeRange`, `pickPracticeRangeHandle`, `dragPracticeRangeHandle`) are removed; `formatPracticeTime` stays.
  - Add `resolveLibraryChartDifficulty` and `resolveLibraryChartDifficultyValue`: a library chart's own `#DIFFICULTY`, else the one estimated from its names, else from its note count, with its `basis`. The difficulty filter and course views now use it, so a chart without `#DIFFICULTY` is listed under the estimated difficulty, as beatoraja does.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.16.0`

## 0.7.0

### Minor Changes

- 0e9771e: An AUTO play's result was indistinguishable from a manual play's. `PlayResult` now carries `autoPlay` for a full AUTO play (a course run takes it from its stages' replays), and the new `isAutoPlayResult` reads it, falling back to the recorded replay's mode.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.1`

## 0.6.1

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`

## 0.6.0

### Minor Changes

- 34d4fcb: Add the PRACTICE range picker's helpers (#948): `resolvePracticeRangeChart` reads a resolved chart's measure starts, length and judged note times, and `binPracticeNoteDensity`, `practiceTimeToX` / `practiceXToTime`, `findPracticeMeasureAt`, `resolveShownPracticeRange`, `pickPracticeRangeHandle`, `dragPracticeRangeHandle` (snapping to measure starts while keeping a range of at least `PRACTICE_MIN_RANGE_MS`, END 0 = to the end) and `formatPracticeTime` (`m:ss.s`) draw and drag the range.

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.14.0`

## 0.5.0

### Minor Changes

- 31c8af0: The new `applyChartLaneCovers` returns the lane covers to draw under a chart's M-SUDDEN and LINEMOVE. M-SUDDEN shows the player's SUDDEN+ cover at its own height, and LINEMOVE adds to the LIFT up to `CHART_LINE_LIFT_MAX`. The player's covers themselves are left unchanged.
- 0df8b03: PRACTICE options work under every judge ruleset (#933): `practiceGauge` accepts every ruleset's PRACTICE gauges, and the new `resolvePracticeSelection` and `keepPracticeGauge` turn the stored options into the PRACTICE a play under a ruleset runs (its own gauge, GAUGE CATEGORY under beatoraja only, JUDGERANK and TOTAL except under AC).
- e98956a: The lane options offer RANDOM, S-RANDOM and CONVERGE once per source under every judge ruleset (`lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM`, ...), with the ruleset's own first, and BATTLE as `beatoraja:BATTLE` and `dx:BATTLE` (ADR 0019). `RANDOM_CYCLE` holds LR2's six own lane options (OFF, MIRROR, `lr2:RANDOM`, `lr2:S-RANDOM`, SCATTER, `lr2:CONVERGE`), so an LR2 skin's RANDOM button draws each on its own cell. The new `isRandomModeChoice` accepts these and the bare names older settings hold, which `resolvePlayOptionValue` and `resolvePlayOptions` keep as the ruleset's own.

### Patch Changes

- f2de2f7: A single play's result lamp now follows the judge ruleset's assist rule. An assisted clear shows LIGHT ASSIST EASY or ASSIST EASY under beatoraja rules, at most EASY under LR2's and ASSIST EASY under That-Which-Must-Not-Be-Named's. Before, it showed the gauge's lamp.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-engine@0.13.0`

## 0.4.0

### Minor Changes

- 7296a08: Preserve declared generic bmson play variants and key counts in the library even when only a few keys contain notes.
- 130d6c6: Add compulsory chart hi-speed state that bypasses user limits and temporarily overrides user, course and replay speed controls. Preserve the underlying user view for exact restoration and separate replay recording.
- 0f76f24: Expose the bmson zero-total policy in shared play options, with validated choices and a beatoraja-compatible default.
- 5486973: Offer AUTO and COUPLE battle selections while retaining OFF as the compatibility default.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.3.0

### Minor Changes

- 3f14736: Accept final full-combo eligibility in score inputs and preserve broken combos when finishing a play, keeping result lamps and combo displays consistent after empty POOR.
- 7b3a2d3: A search that starts with `?` is a chart filter expression, the SQL `WHERE` clause beatoraja random courses use: the list shows the charts it selects (from every folder at the root), in its own `ORDER BY` order when it has one. Charts are read through the new `Library.chartFilterRecord`, else `libraryChartFilterRecord`. An expression that does not parse filters nothing, and `browseSearchError` says why. New `parseBrowseSearch`, `browseSearchError`, `libraryChartFilterRecord` and `filterEntriesByChartQuery`.
- ef7acdf: Add the `playStop` system sound slot and map LR2 `STOP` and beatoraja theme paths to it.
- c772213: Add `PlayResult.fromReplay` (and a `fromReplay` option of `playResultFromPlayState` and `playResultFromCourseRun`), so a skin can mark the result of a replay played back, a course replay's stage and course results included.
- e6ae625: Add the play options and choices of the judgment, hi-speed and view options, the lane arrangements, the chart modifiers, the gauge options, the battle and conversion modes, CUSTOM JUDGE and PRACTICE, among them:
  
  - START BPM hi-speed anchoring, keeping LR2's button order.
  - The source-defined OFF, ON, SUDDEN-only and HIDDEN/LIFT-only display-area visibility choices.
  - OFF, AC LEGACY NOTE and beatoraja LN REMOVE.
  - EX-HARD through the shared option validation, keeping LR2's gauge cycling.
  - `judgeTimingAutoAdjust`, the automatic judge timing mode (`'OFF'`, `'BEATORAJA'`, `'LR2-ON'`, `'LR2-SILENT'`, default `'OFF'`) (#777).
  - `bpmChangeWarning` (off by default) for AC 34's BPM-change warning.
  
  SUDDEN+ is kept as a fraction of the lane above the LIFT, with a LIFT per side switched on and off on its own, and the floating hi-speed's covers as fractions of the whole lane. `resolveConstantVisibility` decides Visual CONSTANT and takes `noSpeed`, which turns it off for a course with the `NO_SPEED` constraint, as beatoraja's `LaneRenderer` does. A two-player play has a 2P result (`PlayResult.secondPlayer`).
  `resolveRandomModes` offers the lane options only one source defines under every ruleset: R-RANDOM, SPIRAL, H-RANDOM, ALL-SCR, RANDOM-EX, S-RANDOM-EX and the PMS arrangements (beatoraja), and SCATTER (LR2), while CONVERGE stays with LR2 and beatoraja. Its second argument marks the 1P side of a chart copied onto both sides, which adds SYNCHRONIZE RANDOM and SYMMETRY RANDOM, and `isDuplicatedBattleChoice` tells those battle modes apart (#774).
- ae3d2e3: `LibraryCourse.randomMix` marks LR2's RANDOM MIX bar, and `resolveLR2RandomMixKeyMode` gives the key mode a RANDOM MIX draws under a key filter (7 under ALL, as LR2 does).
- 9f91b58: Add the replay slot model (`REPLAY_SLOT_COUNT`, `ReplaySlotState`, `firstReplaySlot`, `stepReplaySlot`) and the `resultClose` / `courseClose` system sound slots, which `resolveResultJingles` returns as the result's `close` sound.
- b5c2d3f: `reducePlayState` takes a `seek` event with the engine's `PlaySeekSnapshot`: the play state becomes the one the engine rebuilt at the second sought (graphs, timings, early / late counts, gauge, EX score, combo and max combo), so a play that seeks reads as one that judged the same notes live, and a frame's own `combo`, `maxCombo` and course combo win over what the judgments counted. `ReplayViewCursor.seek(timeUs)` returns the recorded view at a seek target, even within the previous change interval, so hosts can reapply it.
  Play results carry a `practice` flag and omit replay data when they are practice, and live course-stage outcomes are carried apart from replays so a practice course builds its result without a course replay.

### Patch Changes

- 7e0797c: Resolve course results using the new identifier of the That-Which-Must-Not-Be-Named ruleset.
- b986ef2: LR2 full combos now show a cleared result even below the gauge border, keeping the result verdict consistent with its FULL COMBO lamp.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-model@0.7.0`, `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.2.0

### Minor Changes

- bae00ea: Use `PlayResult.chart` and `PlayResult.replay` for result data, and `JudgmentKind` / `JudgmentTiming` for judgment types. Rename the current-view snapshot helper to `captureReplayView` to distinguish capture from replay-view resolution. Previous names are removed.
  
  Rename the package from `@be-music/scene-model` to `@be-music/player-scene-model` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.6.0`, `@be-music/chart-source@0.4.0`, `@be-music/player-engine@0.10.0`

## 0.1.0

### Minor Changes

- dfc7a17: Provide runtime-neutral, deterministic models shared by built-in, LR2 and beatoraja scene implementations.
  
  - Model chart/folder/course libraries, immutable browsing state, search, sorting, filters, favourites, cursor restoration and play options.
  - Model play state, gauges, scores, timed judgments, hi-speed, lane covers, display values and recorded play views.
  - Model results, course views, course combos, verdicts and system sounds for single plays and course runs.
  
  Use chart-based library vocabulary and canonical abbreviation spellings, including `BGAMode`, `HSFix` and `referenceBPM`.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/player-engine@0.9.0`
