# @be-music/chart-model

## 0.14.0

### Minor Changes

- 6bc9eca: Add the chart asset resolution rules the browser player uses, runtime-neutral, so other hosts resolve a chart's assets the same way:
  
  - the folders looked in: `chartAssetLookupFolders`, `chartAssetCandidatesInFolder`
  - the sound, image and video names tried in order: `chartAudioPathsInFolder`, `chartImageFallbackPaths` and others
  - `isChartVideoPath`, which tells a video by its name. `.m1v` and `.m2v` are videos too, tried after `.mpeg` when a chart's video is not there under its own name.
  - resolvers over a host's own file lookup: `resolveChartAssetKey`, `resolveChartAudioKey`, `resolveChartBGAKey`
- d094152: Add `readBGAOverflowDeclaration`, `detectBGAOverflow` and `resolveBGAOverflow` for KaleidBeat's BGA overflow: `#BGAOVERFLOW 0` / `1` / `Y`, bmson `bga.overflow` with its base size and `center`, and KaleidBeat's guess for a chart that declares nothing (only `.bmp` images, a 256 x 256 one and a larger one, a song folder from 2010 or earlier).
- d125539: Add `planBMDSynthesis`, which lists the sounds a KaleidBeat `.bmd` chart asks a synthesizer for (one for each definition and each length its gate lasts) with the voice each object plays in, `isBMDSoundTempoDependent`, `bmdGateMilliseconds` and `bmdVoiceKey`. A gate lasts from its object to the point its ticks end on the chart's timeline, so a BPM change inside it counts; the voice is the `#WAVxx` slot and the gate's length. A slot listed in `resources.wavSynthesis` plays the sound given there, so a NONSTOP chart keeps the sounds and the SoundFonts of its BMD stages.
- 994e201: Give the generic keyboards of up to 8 keys (4 / 6 / 8 KEY and the like) white and black keys that mirror from hand to hand instead of all-white ones, and export `MAX_COMPACT_GENERIC_KEYS`, the most keys such a keyboard has.
- 20859ab: Add helpers for KaleidBeat's `#CONDITIONAL` blocks, whose branch is picked from the values of the play:
  
  - `collectConditionalBranches` lists the blocks a control flow reaches and the object lines of every branch. The blocks, nested ones included, are in order of position, those at one position in the order of the file, and keep the tags of the branches around them. `bms.conditionalBlocks` of a resolved chart has the same order.
  - `parseConditionalCondition`, `evaluateConditionalCondition`, `selectConditionalBranch` and `findConditionalDefaultBranch` read conditions such as `MISS>=100` and pick a block's branch.
  - `settleConditionalTiming` settles the BPM, STOP and SCROLL objects a branch places before its block: those of `#DEFAULT` hold in every branch, the others never.
  - `conditionalReversalPaths` and `readConditionalReversalPaths` give the LR2 reversals the branches can reach, which play fingerprints contain (`conditionalReversals`).
  - `collectUndrawnControlFlow` lists the lines of these blocks that play by default before any `#RANDOM` / `#SWITCH` draw, and `hasConditionalBlock` tells whether a chart has such a block.
  - Each `#EXRANKxx` change in `resolveChart(json).judgeRank.changes` carries its chart `event`, as each volume change does, so a player can tell the branch it belongs to.
  
  A measure length in a branch is ignored when the measure begins before the block, in the default resolution and the fingerprint as in the play. A block at a rounded position, such as `#CONDITIONAL 2.666667` for two thirds of measure 2, is evaluated at the objects it means.
- 7440758: Leave out the notes that a long note of their lane covers: those after its start and no later than its end. They were judged beside the long note, so whoever held it missed each of them. In BMS they are dropped with their sounds, as in LR2. In bmson they play in the background, as in beatoraja, and `ResolvedChart.coveredBmsonEvents` lists them. LRX charts and Be-Music JSON keep them.
  
  The note counts and the fingerprints of charts with such notes change. `keepCoveredNotes` of `resolveChart` keeps the notes, for a replay recorded with them.
- 519fbe6: Add `resolveExtendedBPM`, the BPM a channel `08` object sets, and `isReversingBPMEvent`, whether that object reverses the scroll. Both read a `#BPMxx` that a BMS chart does not define as -1, as LR2 and the chart's timing do.
- 053cc25: Expose `detectFootPedal` and `ResolvedChart.footPedalChannel` and distinguish pedal charts in play fingerprints. Use `recordedLaneMode` to restore the lane interpretation of a replay.
  
  Honor the prepared channel 26 role in pedal detection and play fingerprints. A recorded pedal layout still takes precedence during replay playback.
  
  Decide the foot pedal of a chart with `#RANDOM` or `#SWITCH` per outcome and pack the `#4K`, `#6K` and `#8K` lanes inside its branches, so that a play fingerprint matches the chart document it comes from. A chart that declares a keyboard inside a branch leaves the match undecided.
  
  Add `hasFootPedalPath`, which tells whether a chart's path marks channel 17 as a foot pedal. The chart document names a pedal only when an outcome of the chart has one.
- a1dda08: Resolve KaleidBeat's extensions, in BMS charts and in the bmson fields that stand for them:
  
  - Long notes that end on `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ`, and long-note mode 4 (HLN), which is `ln_type` 4 in bmson.
  - Potion notes: `ResolvedChart.potions` and `resolvePotionRecovery`. The `event.bmson.recovery` of a potion wins over its object value.
  - Dummy objects: `ResolvedChart.dummyNotes`. The `event.bmson.t` of a dummy long note wins over the chart's long-note mode.
  - `ST` bar lines, and the `#EXRANKxx` changes of a bmson chart's `judge_rank_events`.
  - The FREE ZONE objects `SF`–`SI` as judged zones, those read from bmson `free_zone_channels` included: `ResolvedNote.judgedZone` on the zone, `zoneInner` on the scratch taps inside it. Overlapping `SF` / `SH` objects merge, and an `#LNOBJ` object ends a zone.
  - The `#OPTION` words, also from bmson `info.options`: `resolveOptionWordFlags` and `parseOptionWordDeclaration`.
  - The mine damage of a `.bmd` chart, which is in base 62. `resolveLandmineDamageBase` gives the base of a chart's mine damage, `36` for every other chart, `#BASE 62` included.
  - `#MAKER`: `resolveBMSSubartist` reads a BMS chart's `#SUBARTIST` and falls back on it.
  
  `classifyExtensionChannel`, `isExtensionChannel`, `parseBMDSoundDefinition`, `isLongNoteMode` and `isCountedNote` are new exports. `countScoredNotes` counts a judged zone once and leaves its inner notes out.
  
  Potions and dummy objects count as a use of their lane for the lane mode, in the fingerprint too. The fingerprint lists a potion among the mines with a negative damage and each `SF`–`SI` object among the notes under its channel, and adds `playOptions.strictMine` for a chart that declares `STRICTMINE`. A chart that uses none of these extensions keeps its fingerprint.
  
  Resolve the scratchless keyboards that `#4K`, `#6K` and `#8K` declare, with empty columns intact. Play fingerprints include their declared layouts.
- b46b8d5: Add `resolveLaneSide`, which tells the play side a lane is on. The channel's bank does not: keys 6 to 9 of a PMS chart, the keys past 35 of a generic keyboard and a foot pedal on channel 26 are on 2P channels and belong to the one player.
- 9646235: Fixes long notes and sounds of BMS charts that write several objects at one place or `#LNOBJ` objects in a row, or mix `#LNOBJ` with `5x` / `6x` channels. The charts it changes get new fingerprints:
  
  - `#LNOBJ` objects in a row pair as in LR2: one with no note to end is an ordinary note, and the next one ends it as a long note. It used to stay a tap, and so did every one after it.
  - An `#LNOBJ` object no longer ends a note that lies before a `5x` / `6x` long note of the same lane, which laid one long note over the other. The note stays a tap, as in beatoraja.
  - A `5x` / `6x` start that an `#LNOBJ` object ends is now one long note, as in LR2 and beatoraja. It was two ordinary notes.
  - Two `5x` / `6x` objects at one position no longer turn every later start of the lane into an end.
  - An `#LNOBJ` object at the position of a `5x` / `6x` object ends no note on whichever grid the two are written. It did when their grids differed.
  - A note added in an editor at a place where several lines have an object no longer stops the `#LNOBJ` end on the last of those lines from ending its long note. The added note itself was not played.
  - `collectSampleTriggers` and `ResolvedChart.sampleTriggers` leave out an object that a later line of the same lane and position replaces, with a note or an `#LNOBJ` end, so rendered audio and previews no longer sound a note the player does not play.
  
  Add `pairLaneObjects` and `createLaneRoleReader`, the one reading of which objects of a lane start and end its long notes: `#LNTYPE 1` pairs, `#LNOBJ` and KaleidBeat's end objects. `resolveBMSLongNotes` and `resolveLNOBJLongNotes` are built on them.
- 487581f: `matchChartDocumentOutcome` tells whether a play fingerprint document is one of the outcomes of a chart fingerprint document's `#RANDOM` / `#SWITCH` branches, from the documents alone, so a verifier without the chart file can refuse a play whose chart the claimed chart cannot resolve to. It composes at most `CHART_DOCUMENT_OUTCOME_LIMIT` (256) combinations of branches, narrowing each factor to the branches the play document fits when there are more, and answers `outcome`, `not-an-outcome` or `undecidable`.
- e1dcb97: Add `resolveChartMIDIFile`, which gives the MIDI file a chart names with `#MIDIFILE` and the `#SOUNDFONT` it asks for, and `createMIDIFileEvent` and `midiFileSampleKey`, the background object and the sample key an audio backend plays the rendered file with. No chart holds that object, so notes, replays and fingerprints stay as they were.
- 573c34f: Drop a mine on a note or inside a long note, both ends included, and keep one mine per lane and position, the one of the first line as in beatoraja. LR2 and beatoraja play no mine inside a long note; Be-Music kept them, so holding the note set them off. `keepCoveredMines` of `resolveChart` keeps every mine, for a replay recorded with them, and `createMineCoverTest` tells whether a note leaves no place for a mine.
  
  Count mines and invisible notes when deciding between 5, 7, 10 and 14 KEY, as beatoraja does. A chart whose 6th, 7th or 2P lanes hold only such objects now plays in the larger mode, and is no longer shown with those lanes missing.
  
  The play fingerprint changes for the charts either rule affects. The chart fingerprint of a chart with `#RANDOM` or `#SWITCH` also changes when it has mines or invisible notes on the 6 / 7 key or 2P lanes.
- 5998375: Give the beats before a chart starts. `createBeatAtSecondsResolverFromTimingResolver` takes the second a play starts at: with one below 0, the beats up to the chart's start are negative and run at the header BPM. `TimingResolver.openingBPM` is that BPM where a change on the chart's first beat replaces it.
- de8c42a: Of several BPM, STOP, SCROLL or SPEED objects at one position, the one of a `#RANDOM` or `#SWITCH` branch always counted, even when a line of the chart stood below it. `compareEvents` and `sortEvents` now put them in the order of their lines (`bmsLineOrder`), so the later line counts as in LR2 and beatoraja. The length of a measure (`02`) follows the same rule, and so do the lines of a `#CONDITIONAL` branch. The fingerprints of charts with such lines change.
  
  Add `isFileOrderChannel`, which tells the channels this holds for, and `replacesMeasureLength`, which tells which of two lengths of a measure counts.
- af341c5: Add `wavNameBytePrefixOfText`: the first two bytes of a `#WAV` file name in hex where its text alone tells them, as for every ASCII name. `bms.wavNameBytePrefixes` lists the bytes of the other names.

### Patch Changes

- 6c91a12: A mine with a lower-case value in a `#BASE 62` chart, such as `0a`, dealt the default 4%. Its value is now read in base 36 whatever its case, as in beatoraja, so `0a` deals 10%. The fingerprint of such a chart changes.
- d0f43d1: Finding a chart's play mode looks at each channel once instead of at every object, so listing a chart takes less time.
- e34e484: The fingerprint of a BMS chart with a negative `#BPM` header, which plays as reverse scroll, keeps that BPM instead of writing 130. The Scoreboard refused genuine plays of such a chart as another chart's. These charts get new fingerprints.
- 94c1b7e: A line inside nested `#IF` blocks, or after an `#IF` whose `#ENDIF` is missing, plays by the innermost open `#IF` alone, as in LR2 and beatoraja. The `#IF` blocks around it had to be taken too. The fingerprint of a chart with such blocks changes.
- 1fc3903: The fingerprint of a chart with more than about 115,000 objects of one kind is computed. It threw a `RangeError`.
- 9aeae4a: Compute the fingerprint of a chart with many `#RANDOM` blocks or `#EXWAV` declarations in time that grows with their number instead of its square. The fingerprints are unchanged.
- 004a1ea: A long note of a bmson or LRX chart that ends on the pulse of a STOP could end after the STOP, on a triplet grid or with uneven bar lines, so its release was due late by the whole STOP. It now ends before the STOP, as in BMS charts and in beatoraja. Chart fingerprints do not change.
- 9ca4496: Keep STEALTH active when a simultaneous HIDDEN OFF follows it on channel A6, as nanasigroove does.
- 3f8f56e: Read `#SPEED` as Bemuse and beatoraja 0.9.0 do: the first keyframe's value holds from the start of the chart, and a negative value counts instead of being ignored. The chart and play fingerprints of a chart whose first `#SPEED` comes after the start with a value other than 1, or that has a negative one, change with it. Every other fingerprint stays the same.
- Updated dependencies: `@be-music/chart-source@0.10.0`, `@be-music/shared-utils@0.9.0`

## 0.13.0

### Minor Changes

- c11ad5c: Add `sortEventsInPlace`, which sorts a large event list measure by measure in `compareEvents` order. Compare in-range integer positions in `compareEvents` with plain arithmetic, and reuse the key order of the previous object while canonicalizing a fingerprint document, which makes fingerprinting a large chart about 6% faster.

### Patch Changes

- 1b03794: Resolve signed initial BMS tempo and the exact position at a negative STOP boundary using LR2 timing.
- Updated dependencies: `@be-music/chart-source@0.9.1`, `@be-music/shared-utils@0.8.1`

## 0.12.0

### Minor Changes

- be797a5: Add `resolveBmsExWAVDeclarations`, the `#EXWAVxx` declarations no later `#WAVxx` redefined, which filename, volume and playback resolution now use. `#EXWAVxx` also reads nanasigroove 1.552's `r` rate multiplier (clamped to 1 at or below 0 and to 2 above it, applied after `f`) and a repeated flag letter, which replaces the earlier value; both used to make the line invalid.
- 398f2dd: `resolveLRXBGAProgram`, `sampleLRXBGA` and `easeLRXBGA` resolve an LRX chart's BGA as plugout draws it: six slots (base, four layers, POOR), each showing its latest note, eased between keyframes by `acc` with the image id counting up.
- 212d164: `ResolvedNote.chainSounds` lists the LRX chain notes tied to a judged note: each one that follows it on its lane before the lane's next note, with its delay from the note (`ResolvedChainSound`, exported). The chain notes stay in the background sample triggers, at their own times. `playsAtKeysoundVolume` says whether a sound plays at the keysound volume: a play lane's, or an LRX background sound flagged `keyVolume`.
- 488ba86: Resolve LRX charts: a lane note with a length is a CN lasting its ticks, and `resolveChartPlayVariant` reads the LRX `lanetype` (`ChartPlayVariantInput.lrx`) before the lane rules, so a 10-key chart that leaves the 2P scratch and first key empty is not read as PMS. The fingerprint reads LRX long-note ends from their ticks and carries the `lanetype` among its lane-mode inputs.
- 7011db4: Add `resolveLRXPlayEndSeconds`, the time an LRX chart's play ends in plugout: at its end-of-song note (`c="309"`), else 3 s after its last sound note.
- e5dce2a: Give each sample trigger its own playback: `TimedSampleTrigger` gains `sampleGain`, `samplePan`, `samplePlaybackRate`, `sampleAttackSeconds` and `sampleReleaseSeconds`, and an LRX note fills them and its window (`sampleOffsetSeconds` / `sampleDurationSeconds`) from its `vol`, `pan`, `frq`, `atk`, `rls`, `ost` and `len`, stretching the times by plugout's integer `44100 / frq` factor.
- 346b21a: Add `isPMSChartPath`, which names `.pms` and Nanasi Groove 2's `.n2s` as PMS charts. The play variant and the fingerprint's lane-mode extension use it, so an `.n2s` chart is 9 KEY and fingerprints like the `.pms` file it holds.
- 355fc10: The chart gameplay program gains version 3, which reads GOOD2BAD, GREAT2BAD, HELLJUDGE and ADDMINE as nanasigroove does; `isLegacyChartPlayOptionProgram` tells older programs apart, and `withPlayerChartPlayOptions` adds a player's own GOOD2BAD / GREAT2BAD and HELLJUDGE where the chart sets none.
- 5002b99: `PlayerChartPlayOptions` accepts the player's NOTES conversion, which `withPlayerChartPlayOptions` adds where the chart declares none, and a chart gameplay program with NOTES compiles as version 3.
- cce5da4: Add `playerChartPlayOptionsOf`, which names the CRAZY gameplay options of an effective chart gameplay program that the player added: those the chart's own declaration does not set, as they ran.

### Patch Changes

- e9cb57e: Preserve the later BMS normal-note object at a shared position when resolving or round-tripping charts with source line order.
- af62160: Default to BMS LNTYPE 1 when the chart omits the header, matching reference playback.
- d486332: Use only the last active BMS LNOBJ declaration as the long-note end marker. This can change the notes and fingerprint of charts with repeated declarations.
- 6c53c1b: `#LNOBJ` now pairs only the objects left after a later line of the same measure and channel overwrites an earlier one. An end object a later line replaced with a note used to end the note before it and show up as a tap of its own, and a start replaced by an end object left both as taps; they now pair as the remaining objects say, the same objects the notes are chosen from.
- a491aac: Keep reverse scroll moving past the chart head when negative BPM has reversed the display, matching LR2. An undefined BMS BPM slot now reverses at 1 BPM, which can change the fingerprint of charts using those slots.
- beba6e9: An LRX hidden (`dmg="0"`) lane note is also an invisible note on its lane, as plugout makes it the lane's keysound once it plays; it still plays in the background. A hidden chain note follows no note.
- 4ee342f: Keep the events a fingerprint delta replays in the object shapes of parsed events, so comparing and sorting them stays fast.
- 624db83: Apply zero damage to bmson mines that omit damage.
- Updated dependencies: `@be-music/chart-source@0.9.0`, `@be-music/shared-utils@0.8.0`

## 0.11.0

### Minor Changes

- a15f307: Expose chart load warnings, play a non-positive STOP as LR2 does, and add chart BASE-SPEED and charatbeatHDX BGA placement.
  
  - Expose nonfatal warnings on resolved charts, including dropped stacked bmson notes, undefined references and rejected chart options.
  - Add `keysOutBGALayerBlack(json, bmpKey?)`, and let `usesMonophonicWAVPlayback(json, sampleKey?)` take a slot: both follow a slot's own format from `resources.bmpSourceFormat` / `resources.wavSourceFormat`, so a BMS stage in a NONSTOP chart stitched as bmson keeps restarting keysounds on retrigger and keying out layer black. `ResolvedChart.volumeChanges` now also lists the 97 / 98 changes of a bmson chart stitched from BMS stages.
  - Compile initial nanasigroove CRA-RHS declarations as chart BASE-SPEED and include the rate in gameplay fingerprints.
  - Compile charatbeatHDX BGAMODE declarations into the display program.
  - Play a BMS STOP without a positive `#STOPxx` (zero, negative or undefined) as LR2 does instead of ignoring it. LR2 never stores a STOP value at or below 0, so the slot keeps its initial `-1` and the STOP takes `1/192` of a measure (at the BPM in force) off everything after it. `createTimingResolver` now gives such a STOP a negative `StopPoint.seconds`, it takes part in the last-one-wins rule at its position, and `createBeatAtSecondsResolver` jumps the chart position ahead when the STOP is reached. The chart fingerprint (`bmfp0`) carries the STOP as `-1/48` beat, so charts with such a STOP get a new fingerprint. Non-positive bmson stops and `#STP` lines are still ignored.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.8.0`

## 0.10.0

### Minor Changes

- c967103: Add `isHeldLongNote`, which tells a long note a player holds from a FREE ZONE note (`17` / `27`), whose fixed one-beat tail is not a long note, and `isFreeZoneChannel`, which says whether a channel is a FREE ZONE column under a play variant.

## 0.9.0

### Minor Changes

- ebc8500: Charts can now use nanasigroove's chart-authored gameplay options; before, they were diagnosed as unsupported:
  
  - Initial `774:RANDOM_*`, the judgment-related `774:CRAZY_*` options (`GOOD2BAD`, `GREAT2BAD`, `HELLJUDGE`, `ADDMINE`) and `774:NOTES_DOUBLE` / `NOTES_COPY` / `NOTES_DBLCOPY` compile with the new `compileChartPlayOptions` into a versioned `ChartPlayOptionProgram` (`NOTES_OFF` clears `notes`, `CRAZY_OFF` does not), with `parseChartPlayOption`, `isChartPlayOptionDeclaration`, `hasChartPlayOptions`, `CHART_NOTES_OPTIONS` and the other ID lists. The legacy aliases `CRA-HYPER` and `CRA-CPDOUBLE` read as `NOTES_DOUBLE` and `NOTES_COPY`.
  - Initial `774:GAMELEVEL_*` and `774:EXTRA_*` compile with the new `compileChartGaugeOptions`, with `parseChartGaugeOption`, `isChartGaugeOptionDeclaration` and their ID lists.
  - `compileChartOptions` diagnoses their A6 use as `initial-only-option`.
  - The fingerprint documents carry a chart's compiled gameplay options as `playOptions` (also inside `#RANDOM` branches), so charts that differ only in these options get different fingerprints; a chart without them keeps its fingerprint.
- b4610c1: Charts can now use nanasigroove's chart-authored display options from `#OPTION` and channel `A6`; before, they were diagnosed as `unsupported-option` without effect:
  
  - `774:HIDDEN_*` (including `M-SUDDEN`), `774:CHANGE-HS_*` and every visual CRAZY option (`SMALL`, `BIG`, `FADEIN`, `FADEOUT`, `RD-SIZE`, the X / Y / XY / 3D waves, `STAR`, `SPIN`, `CLONE`, `CLONE2`, `S-CLONE`, `LINEMOVE`, `LINEMOVE2`, `HIDJUDGE`, `DARK`, `DARK2`, `REVERSE`).
  - The legacy `774:HID-*` / `774:CRA-*` IDs, in initial declarations only (`initial-only-alias` on A6), with `resolveChartLegacyOptionAlias`.
  - `compileChartOptions` emits effective-program version 3 (`CHART_OPTION_PROGRAM_VERSION`) with the new `hidden`, `changeHS`, `crazySize`, `crazyWave`, `crazyColor`, `crazySpin`, `crazyClone`, `crazyLine`, `crazyJudge`, `crazyDark` and `crazyReverse` fields.
  - The sources give no thresholds, curves or periods, so `resolveChartNoteVisual` (with `tint`, `rotation` and `clones`) and its parts implement documented Be-Music formulas deterministically: `resolveChartHiddenAlpha`, `resolveChartChangeHSProgress`, `resolveChartCrazyScale`, `resolveChartCrazyXOffset`, `resolveChartCrazyYProgress`, `resolveChartCrazyWaveScale`, `resolveChartCrazyTint`, `resolveChartCrazyRotation`, `resolveChartCrazyClones`, `resolveChartLineLift`, `resolveChartPlayfieldVisual`, plus `parseChartVisualOption`, `isChartVisualOptionValue`, `hasChartVisualOptions`, `hasChartPlayfieldVisual`, `chartVisualOptionFieldsOf` and `chartVisualHash01`.
- 6a60505: Add `resolveReferencedBmsWAVResources`: the effective WAV resources that some sample event of the chart names, leaving out slots only declared, named only by landmines, or only tweaked by `#WAVCMD` / `#EXWAV`.

### Patch Changes

- cd2a0bd: Chart text (channel `99`) shows pomu `#SONGxx` text for an index `#TEXTxx` leaves undefined, whichever line comes first; the miss text stays nanasigroove's `#TEXT00`.
- Updated dependencies: `@be-music/chart-source@0.7.0`

## 0.8.0

### Minor Changes

- d61020f: Add an optional `allowLongKeys` argument to `parseBmsBGA` so internal mixed-NONSTOP bmson resource references can exceed two characters without truncation. Ordinary BMS parsing keeps its existing two-character normalization.
- ae5ec48: Expose BGA opacity timelines and time-based selection for channels `0B`–`0E`. Interpret nonzero hexadecimal bytes independently of the resource-id base, use chart timing including STOPs, and restore prior opacity when seeking backwards.
- ec732e0: Expose constituent bmson slices on resolved layered notes so one judged note retains its complete input sound. As in beatoraja, the first sound channel's note is kept and a stacked note of another length is dropped with its sound; the chart still loads.
- 31ad44a: Attach bmson up slices to matching long-note tails as endSoundEvent. Keep unmatched definitions as silent slicing boundaries and resolve duplicate end sounds deterministically.
- bcf7edc: Expose deterministic bmson BGA event-layer resolution: sequences with authored millisecond frame times, header-index references, missing images and end markers, conditional image sets and frame lookup. Event-layer consumers can keep ordinary layer changes as selection clears, conditional and sequence events stay out of the normal image timeline, and resolved event cues retain NONSTOP stage ownership, trim anchors, FIT playback rates and exclusive animation windows. A selected conditional MISS definition clears an earlier POOR image so it cannot reappear after a short sequence ends. An `id_set`-only `bga_events` or `poor_events` entry reads beatoraja's default id 0: it shows header id 0 when one exists and otherwise changes nothing.
- 73d56ff: Add deterministic chart-text timeline construction and lookup for BMS channel 99, including quote decoding, replacement/clearing, missing references and separate TEXT00 miss metadata. Stop treating channel 99 as a sample trigger, preventing an unrelated WAV from sounding.
- 9a70860: Add versioned effective chart-option compilation and stateless lookup. Execute native HI-SPEED values without user-control clamping, retain initial numeric HSP aliases and report unsupported, malformed or disallowed declarations.
- dd9ba17: Resolve WAVCMD pitch and sounding-time limits together with EXWAV native-rate frequency and stereo balance. Export shared modifier collection and playback resolution with documented dialect bounds and composition rules.
- 3a1e5da: Resolve EXWAV-only sample filenames consistently and use MacBeat percentage volume (100 is unity). Add resolveBmsWAVResources and wavCmdVolumePercentToLinearGain. Parse WAVCMD 02 as duration rather than loop, reject malformed EXWAV parameters and constrain playback attenuation to its dialect bounds.
- 1a8aa70: Resolve initial charatbeatHDX LONGMODE declarations into CN/HCN notes and conditional fingerprints, with explicit LNMODE taking precedence and timed changes diagnosed.
- 7ea3be3: Add collectBmsWAVVolumeMultipliers to combine WAVCMD, EXWAV and intrinsic slot gain consistently without rounding composed stage volume.
- adfaf40: Add `buildChartOptionTimeline` to collect resolved initial OPTION declarations and timed A6 references without splitting vendor arguments or inventing vendor semantics. Preserve missing references for diagnostics and require branch resolution first.
- 4ecee8b: Remove helpers that implemented superseded interpretations: `parseBMSSwBGA`, `pickSwitchingBGAFrame` and `BMSSwitchingBGA` (cue-driven SWBGA; use `parseBMSKeyBoundBGA` and the A5 timeline), `resolveBmsBmpARGB` (slot tint; use `resolveBMSExBMPColorKey` and the A1–A4 tint timeline), and `wavCmdVolumeByteToLinearGain` (use `wavCmdVolumePercentToLinearGain`).
  Rename `BMSExWAV.volumeCentibels` to `volumeMillibels` and `exWAVVolumeCentibelsToLinearGain` to `exWAVVolumeMillibelsToLinearGain`: the value is in hundredths of a decibel (millibels), not centibels.
- a69f267: Preserve generic bmson keyboards as distinct generic-N play variants with 1–70 ordinary keys, declared empty columns and layout-aware fingerprints. Expose bounded generic-hint resolution and shared lane tables.
- 1618b3e: Add `pickBGATint` and resolve channel-scoped A1–A4 ARGB controls in BGA timelines. Share alpha with 0B–0E opacity changes while retaining each plane's RGB multipliers, with deterministic equal-time selection and seek restoration.
- 12a52f6: Add `resolveBMSExBMPColorKey` and `applyBMSColorKey` for strict EXBMP color-key selection and alpha-aware RGBA8 matching. Preserve unrelated colors and source alpha instead of treating the tuple as a multiplicative tint.
- c688817: Add standard SWBGA parsing, A5 selection timelines and millisecond frame selection, preserving packed BMP00 frames and raw ARGB fields. Exclude A0–A6 controls from WAV sample triggers so matching resource ids cannot play unrelated audio.
- af3fa9a: Add optional selection-window and source-video-rate metadata to input-bound BGA cues so NONSTOP hosts preserve stage ownership and FIT timing without changing the external BMS grammar.

### Patch Changes

- aee87a3: Cut bmson stems at every distinct note pulse so missed continuation notes stay silent, and resolve mixed BGM/playable slice lists in timeline order.
- 32c7fb5: Resolve bmson scroll values beyond the BMS resource capacity and fingerprint STOP durations by their actual values, including deduplicated and edited resources.
- 4ba21e4: Parse whitespace-separated EXWAV parameters in authored flag order so multi-parameter declarations retain the correct filename and volume. Keep earlier comma-separated input compatible.
- 49199ab: Resolve duplicate BPM, STOP, SCROLL and SPEED objects on one channel at one position by file order, so the later line wins as in beatoraja, instead of by the larger object id. `#xxx08` still beats `#xxx03` at one position, as in LR2, and a duplicated STOP still applies once.
- 409105f: Parse standard `#EXBMPxx a,r,g,b filename` declarations as well as the previously accepted comma-before-filename form. Preserve spaces and commas in filenames so players can locate these resources.
- Updated dependencies: `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`

## 0.7.0

### Minor Changes

- a82ec63: Resolve extended bmson resource keys, source-audio slice coordinates and explicit TOTAL units so stitched mixed-format NONSTOP charts retain their playback data.
- 603b23a: Export the shared `resolvePoorBGAMode` parser so browser and terminal BGA rendering use the same chart policy.

### Patch Changes

- 745a0db: Rename the internal names of the That-Which-Must-Not-Be-Named lane layouts and mode detection.
- 6b0ac13: `computeChartFingerprint` is faster on `#RANDOM` / `#SWITCH` charts (about 40% on the heaviest, `_random_s4.bms` 118 → 72 ms), with byte-identical fingerprints: outcomes that change only events reuse the notes already resolved for a lane with the same events, the lane buckets merge in order instead of being re-sorted, and the diff against the top-level content finds the shared runs by comparing fields instead of keying every note. Checked against every chart of a 5,537-chart collection and 400 generated control-flow charts.
- Updated dependencies: `@be-music/chart-source@0.5.0`, `@be-music/shared-utils@0.6.0`

## 0.6.0

### Minor Changes

- 559897f: Rename the package from `@be-music/chart` to `@be-music/chart-model` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.4.0`, `@be-music/shared-utils@0.5.0`

## 0.5.0

### Minor Changes

- 8a051a5: Provide a shared chart-resolution API for timing, judging, playback, rendering and fingerprinting.
  
  - Add `resolveChart` with lazily computed playable notes, long notes, mines, invisible notes, sample triggers, tempo changes, bar lines, BGA cues, scroll and speed changes, judge-rank inputs and TOTAL.
  - Expose timing resolvers, sample-trigger helpers and timeline builders through `@be-music/chart-model`.
  - Define shared play-mode layouts for 5, 7, both 9-key layouts, 10, 14, 24 and 48 keys, including scratch, FREE ZONE and keyboard-wheel mappings.
  - Evaluate RANDOM and SWITCH control flow from explicit `RandomDraws` so playback, replay and verification use the same branches.
  - Add chart and play fingerprints with canonical fingerprint documents. Chart fingerprints preserve control-flow alternatives; play fingerprints identify the selected branches.
  - Match LR2 negative-BPM reversal timing and display values, keep the last duplicated BMS STOP at a position, and preserve authored bmson bar lines.
  - Reduce sorting work when resolving long notes.
  
  Migration: use the canonical uppercase-abbreviation exports and fields. Timing and timeline APIs previously imported from the audio renderer or player now come from this package. Fingerprint version `bmfp0` remains a development format.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.3.0`, `@be-music/shared-utils@0.4.0`
## 0.4.0

### Minor Changes

- 202a28b: Recognize the 24-key (Keyboardmania) lane channels, so charts authored past the classic nine columns classify and extract like any other playable chart.
  
  `ChartPlayVariant` gains `'24'` and `'48'`. `resolveChartPlayVariant` now checks the extended lane channels (`1A..1Z` / `2A..2Z`) before every other rule and returns `'48'` when the chart also uses the 2P side, `'24'` otherwise — ahead of the `.pms` extension, the `#PLAYER 3` + `17` POPN-9 signature, and the "full `11..19` 1P keyboard" rule, each of which a 24-key chart would otherwise trip.
  
  The `<side><lane>` channel predicates accept the extended `A`-`Z` lane codes alongside the classic `1`-`9`: `isPlayableChannel` (`1X` / `2X`), `isLandmineChannel` (`DX` / `EX`), `isBmsLongNoteChannel` (`5X` / `6X`), and `isPlayLaneSoundChannel`. `mapBmsLongNoteChannelToPlayable` maps the extended long-note columns onto their playable counterparts (`5A` → `1A`, `6O` → `2O`).

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.2.2`

## 0.3.1

### Patch Changes

- @be-music/chart-source@0.2.1

## 0.3.0

### Minor Changes

- 06a2db9: `resolveChartPlayVariant` now detects PMS-STD / POPN-9 charts authored as `.bme` / `.bms` instead of falling through to That-Which-Must-Not-Be-Named heuristics.

  - BME POPN-9 — `#PLAYER 1` + every channel `11..19` populated maps to `'9'` (That-Which-Must-Not-Be-Named 7K never lights all nine columns).
  - PMS-STD on any extension — any of channels `22..25` AND no traditional That-Which-Must-Not-Be-Named 2P channels (`21` / `26..29`) maps to `'9'`.

## 0.2.0

### Minor Changes

- 632f274: Thread the chart's `#BASE 62` object-ID base through every `parseInt` / `toString` site so serialised charts round-trip without dropping casing. Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.2.0`

## 0.1.0

### Minor Changes

- Initial release.

### Patch Changes

- Updated dependencies: `@be-music/chart-source@0.1.0`
