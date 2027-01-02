[Japanese version](./architecture.ja.md)

# Architecture

Be-Music separates chart parsing from playback and puts judgment in a deterministic core. One play loop runs that core. The package boundaries keep these parts independent of the runtime and limit what each needs to do.

The **Source layer** represents the chart file. `resolveChart` is the only function that converts it to the **Resolved layer**, which holds what the player plays. It applies format defaults and conventions, directly or through its helpers, so consumers can use the resolved data as-is.

```mermaid
flowchart TD
  files[".bms / .bme / .bml / .pms / .mbm / .bmc / .bmd / .bmson / .n2s / .lrs / .json"]
  source["BeMusicJSON<br/>Source"]
  flat["Chart with branches resolved"]
  resolved["ResolvedChart<br/>Resolved"]
  player["Engine"]
  renderer["Audio renderer"]
  tui["Terminal player"]
  web["Browser player"]
  skin["Skin SDK"]

  files -->|"Parse"| source
  source -->|"Resolve branches"| flat
  flat -->|"resolveChart"| resolved
  resolved --> player
  resolved --> renderer
  resolved --> tui
  resolved --> web
  resolved --> skin
```

Replay processing, audio rendering, each player, and the skin SDK read the resolved chart. The sections below identify the functions that parse the chart and resolve its branches and timing.

## Source layer

`BeMusicJSON` ([JSON spec](./json-spec.md)) represents a BMS or bmson file faithfully: raw channels and object values, header tables, measure lengths, the `#RANDOM` / `#SWITCH` blocks (`bms.controlFlow`), the bmson extensions, and the preservation data a round trip needs. Only `@be-music/chart-parser` and `@be-music/chart-writer` write it, and only they need to know how a file spells something.

A parsed chart still carries its control flow. Its `events` hold only the unconditional objects.

## Control flow and `RandomDraws`

The `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` outcomes of one play are a value, `RandomDraws`: one entry per line in file order. A host draws them once with `drawRandomOutcomes` (`@be-music/chart-model`) and resolves the chart with `resolveBMSControlFlowWithDraws` (`@be-music/chart-parser`), or does both with `resolvePlayChart` (`@be-music/player-engine`). It then hands the same chart and draws to every consumer of the play: the scene, the engine, the result screen and the replay. `evaluateControlFlow` in `@be-music/chart-model` is the only evaluator of the branch semantics. Applying the active header lines stays in the parser, because it reuses the parser's directive table. See [Player spec — Handling control syntax](./player-spec.md#handling-control-syntax).

A song list shows a chart before any draw is made: its unconditional content plus the `#DEFAULT` branches of its KaleidBeat `#CONDITIONAL` blocks, because every play starts from those branches. A block inside an `#IF` or a `#SWITCH` depends on a draw and stays out. `resolveUndrawnControlFlow` (`@be-music/chart-parser`) builds that chart, and returns a chart without `#CONDITIONAL` as it is. `resolveListedChart` (`@be-music/player-scene-model`) keeps the built chart for each library chart. The select screen takes the note count, length, BPM range, play variant, judge rank, TOTAL, LN mode and sound preview from it, the PRACTICE bar picker its score, and a Registry scan its statistics. The images (`#STAGEFILE`, `#BANNER`, `#BACKBMP`) come from the parsed chart itself, as on the decide and play screens. Fingerprints, the writer and a play take the parsed chart itself.

## Resolved layer

`resolveChart(chart, options)` in `@be-music/chart-model` ([`resolved-chart.ts`](../packages/chart-model/src/resolved-chart.ts)) returns a `ResolvedChart`. The function is pure: the same chart and options always give the same value. The heavy parts are computed on first access and then kept, so a consumer pays only for what it reads.

| Field                                               | Contents                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`, `sourceFormat`, `idBase`                  | The control-flow-resolved source chart (metadata, resources, raw sections) and its object-ID base                                                                                                                                                              |
| `randomDraws`, `hasUnresolvedControlFlow`           | The draws the chart was resolved with, and whether control flow is still on the chart. If it is, only the content outside it is resolved. A song list shows this before any draw, with the `#CONDITIONAL` defaults applied first                               |
| `playVariant`, `layouts`                            | The lane mode (the host's `playVariant`, otherwise `resolveChartPlayVariant` over the lanes in use and `chartPath`) and its play-mode table layouts                                                                                                            |
| `notes`                                             | Judged notes, `kind: 'tap' \| 'ln'`, with `channel` (the playable `1x` / `2x` lane), `beat`, `seconds`, `endBeat` / `endSeconds` / `lnMode` for long notes, `freeZone` for FREE ZONE tails, `sampleKey` and the source `event`. One note per lane and position |
| `shadowedNotes`                                     | Duplicate notes that lost their lane and position to a judged note and carry a different keysound                                                                                                                                                              |
| `coveredBmsonEvents`                                | The bmson notes a long note of their lane covers, which only sound                                                                                                                                                                                             |
| `mines`, `invisibleNotes`                           | `kind: 'mine'` with `damage` (gauge %), and `kind: 'invisible'`, both on the playable lane they sit on                                                                                                                                                         |
| `sampleTriggers`                                    | Every sound the chart triggers by itself or from a lane, with `#LNOBJ` ends and suppressed `#LNTYPE` halves left out and bmson slices (`c`) resolved                                                                                                           |
| `volumeChanges`                                     | BMS `#xxx97` / `#xxx98` dynamic volume changes with their bus and linear gain                                                                                                                                                                                  |
| `timing`, `beatResolver`, `sortedEvents`            | The tempo map (BPM points, STOP and `#STP` points, beat → seconds), measure-aware beat resolution, and the events in chart order                                                                                                                               |
| `reversal`                                          | Where the first negative `#BPMxx` arms LR2's reverse-scroll gimmick (`timing.reversal`, beat and seconds), if the chart has one ([BMS spec — Negative BPM](./bms-spec.md#negative-bpm-bpmxx-via-channel-08-basis))                                             |
| `scroll`, `speed`, `barLines`, `barLinesSuppressed` | SCROLL / SPEED keyframes and bar-line beats (none when bmson `lines: []` suppresses them)                                                                                                                                                                      |
| `bga`                                               | BGA cues (base, layer, layer 2, POOR) from BMS channels and bmson `bga` alike                                                                                                                                                                                  |
| `judgeRank`, `total`, `lnMode`                      | Inputs for the rulesets: `#RANK`, `#DEFEXRANK` / bmson `judge_rank`, the `#EXRANKxx` changes; `#TOTAL` (`absolute`) or bmson `total` (`percent`); the chart-level LN mode                                                                                      |
| `lastNoteSeconds`                                   | When the last judged note, mine or invisible object ends                                                                                                                                                                                                       |

Resolved notes keep a reference to the source `event`. The engine uses it to look up keysounds, and the logs use it to name objects. Play state is not part of the Resolved layer. The engine copies the notes into mutable play notes (`preparePlaybackChart` in `@be-music/player-engine`, which adds `judged` and lets lane options rewrite `channel`) and binds keys to lanes there.

### What stays outside

- **Ruleset choices** belong to `@be-music/player-engine`'s rulesets (`lr2`, `beatoraja`, `dx`, `plugout`): judge windows from the judge-rank inputs, the default TOTAL and how bmson's percentage applies to it, gauge curves, and the windows and gauge ticks a long note is judged with. The kind of a long note (LN / CN / HCN / HLN) is not a ruleset's choice: it is the chart's, or the Long Note Override's ([ADR 0063](./adr/0063-long-note-kinds.md)). The Resolved layer gives them the chart's raw inputs.
- **Judgment-rank defaults**: `judgeRank` holds only what the chart sets. Its `rank` is a `#RANK` and its `exRank` a percentage (`#DEFEXRANK`, bmson `judge_rank`). The bmson `judge_rank` default (100) and the BMS `#RANK` default (NORMAL) are filled by each ruleset and, for song screens, by `resolveDisplayedJudgeRankValue` / `Label` (`@be-music/player-engine/display`), which read the same facts. A replay records the chart's own values ([Judge rank and TOTAL](./replay.md#judge-rank-and-total)) and leaves out what the chart does not set, so the rulesets need the defaults anyway; filling them here would also change the recorded facts of every bmson chart without `judge_rank`.
- **Lane bindings and input**: key assignment, FREE ZONE aliases, scorable notes and lane options (RANDOM, MIRROR, FLIP) are play settings in `@be-music/player-engine`.
- **Rendering and audio output**: how the hosts draw and mix what the Resolved layer lists.

## Play-mode table

Every play mode (5 / 7 / 9 PMS / 9 BME / 10 / 14 / 24 / 48 KEY, and bmson's generic keyboards of 1 to 70 keys) is declared once in `PLAY_MODE_LAYOUTS` ([`play-modes.ts`](../packages/chart-model/src/play-modes.ts)): each lane's kind, side, display slot and BMS channels (visible, invisible, `#LNTYPE`, mine), plus FREE ZONE channels. The bmson `mode_hint` tables, the chart-writer's `x` map, the play-variant lane sets, the engine's lane layout, the TUI lane colours and the skin lane kinds are all derived from it. `ResolvedChart.layouts` is the entry for the chart's variant. See [Player spec — Play-mode table](./player-spec.md#play-mode-table).

## Where the rules live

| Rule                                                                                                                                                  | Module (`@be-music/chart-model`)                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Branch semantics (`#RANDOM`, `#SWITCH`, nesting, unclosed `#IF`)                                                                                      | [`control-flow.ts`](../packages/chart-model/src/control-flow.ts)                                                                   |
| Lane mode (`resolveChartPlayVariant`), lanes per mode, bmson `mode_hint` lanes                                                                        | [`play-variant.ts`](../packages/chart-model/src/play-variant.ts), [`play-modes.ts`](../packages/chart-model/src/play-modes.ts)     |
| Beats from measure lengths, event order                                                                                                               | [`beats.ts`](../packages/chart-model/src/beats.ts) (`createBeatResolver`, `sortEvents`)                                            |
| BPM (`03` / `08`; zero ignored, a negative `#BPMxx` at its absolute value), the LR2 negative-BPM reversal, STOP and `#STP`, STOP at a note's position | [`timing.ts`](../packages/chart-model/src/timing.ts)                                                                               |
| `#LNOBJ`, `#LNTYPE 1` / `2` (and inference), bmson `l` / `t` / `ln_type`, FREE ZONE tails, one judged note per lane and position                      | [`long-notes.ts`](../packages/chart-model/src/long-notes.ts), [`resolved-notes.ts`](../packages/chart-model/src/resolved-notes.ts) |
| Mine damage (base-36 value, bmson `damage`, default 4 %), chart LN mode                                                                               | [`note-rules.ts`](../packages/chart-model/src/note-rules.ts)                                                                       |
| Sample triggers, bmson slices and `c`                                                                                                                 | [`sample-triggers.ts`](../packages/chart-model/src/sample-triggers.ts)                                                             |
| What a chart that plays itself sounds (AUTO, previews, offline renders, loudness), which sounds cut each other                                        | [`sound-playback.ts`](../packages/chart-model/src/sound-playback.ts) (`listAutoPlaySounds`, `createSoundVoiceResolver`)            |
| SCROLL / SPEED keyframes, bar lines, BPM / measure / STOP timelines                                                                                   | [`timelines.ts`](../packages/chart-model/src/timelines.ts)                                                                         |
| BGA cues                                                                                                                                              | [`bga.ts`](../packages/chart-model/src/bga.ts)                                                                                     |

The [Be-Music Fingerprint](./fingerprint-spec.md) reads its items through these same modules, so it identifies a chart by exactly what the Resolved layer plays; it only keeps exact measure positions where the Resolved layer has beats and seconds, and drives `control-flow.ts`'s frame operations for every outcome at once.

Format interpretation is defined in [BMS / bmson compatibility](./format-compat.md), [BMS](./bms-spec.md) and [bmson](./bmson-spec.md). Judgment and gauges follow the [player specification](./player-spec.md); options follow [play options](./play-options.md); family-specific state follows the [LR2](./lr2-skin.md) and [beatoraja](./beatoraja-skin.md) specifications.

## Checking the layer

`test/regression/resolved-chart.test.ts` resolves every chart in `test/fixtures`, for each `#RANDOM` draw the regression corpus pins. It checks the result against the consumer helpers (`extractTimedNotes`, `collectSampleTriggers`, `createTimingResolver`) and against the pinned engine note list, triggers, tempo map and chart facts in `test/regression/__expected__` (see the [regression corpus](../test/regression/README.md)).

## The engine: judge core and one play loop

`@be-music/player-engine`'s engine ([`core/`](../packages/player-engine/src/core)) is a deterministic judge core driven by one play loop. Manual play, a replay and AUTO play differ only in the judge strategy plugged into the loop ([ADR 0003](./adr/0003-one-play-loop.md)).

```mermaid
flowchart TD
  inputs(["clock / key input / recorded replay"])
  subgraph loop["one play loop"]
    session["play-session.ts"]
    run["play-loop.ts"]
    finish["play-finish.ts"]
  end
  subgraph strategies["judge strategies"]
    manual["play-manual.ts"]
    replay["play-replay.ts"]
    auto["play-auto.ts"]
  end
  subgraph core["judge core"]
    judge["judge-core.ts"]
    autoJudge["auto-judge-core.ts"]
  end
  effects["engine-effects.ts"]
  host(["audio session, UI buses, replay, no-TUI trace"])

  inputs --> session --> run --> finish
  run --> manual
  run --> replay
  run --> auto
  manual -->|"step(state, input)"| judge
  replay -->|"advanceJudgeCoreReplay"| judge
  auto -->|"step(state, input)"| autoJudge
  judge -->|effects| effects
  autoJudge -->|effects| effects
  effects --> host
```

- **The judge core** holds everything that decides a judgment in an explicit state object: note selection, the ruleset windows, long-note holds and tails, HCN gauge ticks, mines, auto-scratch, misses, combo, score and gauge. `runJudgeCoreStep(state, input, emit)` (or `stepJudgeCore(state, input)`, which returns the effects as an array) applies one input — `advance`, `press`, `hold`, `release`, `finish` or `abort`, stamped with chart seconds — and reports what happened as effects: sounds and sound stops, gauge / combo / long-note changes, UI cues, replay records and trace lines. It takes key-state input only: a lane is down between its `hold` and its `release` (under ANY KEY between its `press` and its `release`, as the press picks the lane), and a long note is held exactly while its lane is down (or while a let-go one waits out the ruleset's release margin). The core reads no clock, sets no timer and does no I/O, so the same state and inputs always give the same effects. `auto-judge-core.ts` does the same for AUTO play. The LR2 negative-BPM reversal reaches the cores as chart data (`reversalSeconds`, from `ResolvedChart.reversal`): past it they stop sweeping misses and mines and judge presses and releases on the mirrored clock `2R − now`, computed from the input's own chart time.
- **The play loop** runs every play: `manualPlay` and `autoPlay` (`play.ts`) are thin wrappers over an internal `play(chart, options, strategy)`. `play-session.ts` sets the play up: the chart resolved for play, the tempo clock, `preparePlaybackChart`, the ruleset and score, the replay recorder, the UI and input buses and runtimes, the audio session and the no-TUI trace. `play-loop.ts` (`runPlayLoop`) owns the rest: the lead-in, the play clock, the 60 Hz tick and the input wake-up that cuts it short, the horizon, the hold after the chart (`holdAfterChart`) and closing the runtimes. Each tick drains the input commands (`play-controls.ts`: pause, HIGH-SPEED, tempo changes and a replay's recorded ones, view changes for the replay, seeks, interrupts), applies the last seek asked for (`play-seek.ts`, [ADR 0016](./adr/0016-seek-play-loop-command.md): the audio session, the volume changes and the sounds still ringing move to the target, chart time re-bases on the play clock, the judge re-simulates from 0, and the UI gets a `seek` command and a frame of the next generation; `startAtSeconds` is the first seek), queues the realtime audio due by the audio write head (`play-audio-cursor.ts`, one cursor for the volume changes, the background sounds and AUTO play's note keysounds; a session that runs its write head ahead of its output, as the web one does, gets each one's due time on its output clock through `AudioSession.scheduleEventAt` and starts it then, instead of on the tick that queued it), lets the strategy judge, and publishes a UI frame. On a chart with `#CONDITIONAL` blocks the background sounds are queued after the strategy has judged, because the judge takes the branches they follow. Every strategy plays by the same rules: the input runtime starts before the lead-in, and an ESC during it ends the play before the chart's audio starts; the horizon is the chart's end plus the widest BAD reach plus a second, on the play clock; a play ends as soon as its chart is over and judged only without an audio session or a hold (`holdAfterChart`, which settles at the horizon); a play that was not interrupted publishes a closing frame after its end-of-play rules, at the time of its last frame, so the time it shows never steps back; a replay (`replayInputs` set, in either mode) records no tempo, follows `replayTempoChanges` and, given the `replayEnd` of a play that was given up, stops where that play did; a play that seeks records no replay; every frame carries its seek generation and the clock its chart time holds at. `play-finish.ts` (`finishPlay`) ends every play the same way: an ESC returns the summary of an aborted play, a restart or Ctrl+C throws `PlayerInterruptedError`, anything else completes or fails; the replay and the no-TUI trace are closed there.
- **Judgment strategies** (`play-strategy.ts`) say how a play is judged. A manual play can lend its lanes to AUTO while it runs (`play-takeover.ts`, [ADR 0049](./adr/0049-auto-takeover-of-a-manual-play.md)): its judge hands the AUTO judge the combo and the notes in progress, and a new judge core takes them back the same way (`judge-core-handback.ts`). `play-manual.ts` feeds the judge core the play clock once per tick and every key event, stamped with the instant the key went down. An input runtime that declares its key releases (`PlayerInputRuntime.reportsKeyReleases`: the browser's, and the TUI's once the terminal has negotiated the kitty keyboard protocol) is key-state input from its first key; for input that reports no releases, `play-key-inference.ts` infers when each key came up until a `kitty-state` command shows otherwise, and the replay records those releases. `play-replay.ts` re-drives a recorded input stream (`PlayerOptions.replayInputs`) with `advanceJudgeCoreReplay`, from one instant to the next: to each recorded input's microsecond and to the microsecond after each timed judgment (a long-note tail, a miss deadline, an AUTO SCRATCH note, a mine check, from `nextTimedJudgmentUs`), so a replay's judgments do not depend on tick timing or `speed`. `play-auto.ts` steps the auto judge core and queues each note's keysound against the write head, ahead of its judgment. `manualPlay` picks the manual or the replay strategy, `autoPlay` the auto one.
- **The notes in play.** The prepared chart of a chart with `#CONDITIONAL` blocks holds the notes of every branch, because the judge brings a branch in and takes one out as the blocks pick. Only the judge and the replay code read those lists. Whoever draws or counts notes gets them from `listNotesInPlay` (`core/notes-in-play.ts`), which leaves the other branches out: the UI frames, and the browser player's `notes`, `drawNotes`, `mineNotes` and `invisibleNotes`. The arrays are replaced when a block picks or a seek changes what is in play, so a view that keeps something per array rebuilds it then. The note objects are the judge's own, and a list of every branch does not type-check where the notes in play (`NoteInPlay`) are expected. The resolved objects of a prepared chart are named by the branches they are of (`core/every-branch.ts`). `defaultChart` is the chart of the `#DEFAULT` branches: the play starts on it, and its main BPM, BPM graph and loudness are measured on it. `everyBranch` holds the objects of every branch, for whoever loads the sounds the play can come to. `resolvedChart` holds the tempo map, the timelines and the chart facts, and no objects, so reading a list from it does not type-check.
- **Timed judgments** fall due once time has moved past their whole microsecond (the replay's clock). One instant settles long-note tails and held-back releases first, then Hell Charge gauge ticks, then AUTO SCRATCH notes, then misses, then mines, each in channel order; misses are taken at each note's own deadline. `finish` steps through every judgment still pending the same way before it applies the end-of-play rules, and an ESC abort stops where the judge stood (the replay records it as `timeUs` of [`play.end`](./replay.md#how-the-play-ended)). Re-judging a replay steps the same core, so it reaches the gauge in the same sequence even where it clamps. A live play keeps that order whatever its ticks: an `advance` settles each judgment that fell due since the last step at its own instant, and a `press` or a `release` first settles those due before it. A key event can reach the core after a tick that ran past its instant. The core keeps what that tick settled: it judges and records the event at the event's own instant or right after the last judgment settled, whichever is later (`resolveInputSeconds`), and a replay applies the event at that same instant ([Replay — Recording](./replay.md#recording)).
- **Re-judging.** A replay is judged again with the judge core that judged the play ([ADR 0078](./adr/0078-one-judge-for-plays-and-replays.md)). `replay/replay-judge.ts` builds the core's state from what the replay holds, feeds it the recorded inputs and reads the result from its effects; `replay/simulate.ts` is the public API over it. For a chart with `#CONDITIONAL` blocks, `replay/replay-conditional-play.ts` rebuilds what each block did, and `core/conditional-play.ts` runs the blocks as in the play. None of these says how a note is judged: a rule changed in the core changes the play and its re-judging together.
- **Where the rules live.** The rules that depend on the ruleset are in `ruleset/`: windows and classification (`ruleset/judge.ts`), candidate selection (`ruleset/selection.ts`), the gauge (`ruleset/gauge.ts`), and the long-note rules — the mode a ruleset plays, the missed-charge-tail POOR, LR2's late LN-head BAD and the multi-BAD pruning (`ruleset/long-note.ts`). ANY KEY's lane routing is an input-mapping step before judging (`core/any-key.ts`). What can still differ between a play and its re-judging is what the replay records, so `replay/equivalence.test.ts` checks that both reach the same judgments.
- **Services around the loop**: `engine-preparation.ts` (chart resolution for play, load progress, runtime start-up), `engine-audio.ts` (host audio-session initialization and the silent fallback), `engine-clock.ts` (the playback clock, and the scheduler the loop reads the time and waits through), `engine-effects.ts` (the judge's effects onto the host), `engine-trace.ts` (no-TUI output) and `engine-types.ts` (the public types). `engine.ts` is the public facade and the package root: the engine and its types only. What a host's runtimes exchange with a play, the lanes and what a host shows are the `./signals`, `./lanes` and `./display` entries ([Player spec — Entry points](./player-spec.md#entry-points)).

### Engine characterization tests

[`core/characterization/`](../packages/player-engine/src/core/characterization) pins what the engine does, so a refactor can show that it changes nothing it does not mean to: the one play loop (P1) replaced the two drivers they were written against and left every snapshot as it was, and then fixed the drifts between them one pull-request commit at a time, each saying which snapshots it changed. Each case plays a small synthetic chart (normal notes, long notes under each `#LNMODE`, mines, BPM / STOP / SCROLL / SPEED changes, `#EXRANK` changes, a chart that empties a survival gauge, a stitched two-stage NONSTOP chart) live with scripted input, as a replay of its own log and in AUTO, under each judge ruleset. Scenarios add the tempo set at the start and changed mid-play, view, HIGH-SPEED and pause commands, ESC, restart and Ctrl+C, a play that ends on failure, `holdAfterChart`, a course stage's carry-in, no UI, no audio session, an audio clock whose write head runs ahead, the lead-in, terminal input, an AUTO play started partway (`startAtSeconds`) and seek commands (forwards and back, coalesced, paused, in the lead-in, out of the hold, after a tempo change). A snapshot in `__expected__/` holds what a host can observe of each play: the summary, the replay and its re-simulation under every ruleset, the audio session's calls, the judge cues with the gauge, the UI commands and frames, the host callbacks and the text output. `driver-drift.test.ts` checks that manual and AUTO play, and a live play and its replay, agree where the old drivers drifted apart, including a play from input without key releases, whose replay and re-simulations now reach its live result. `seek-invariants.test.ts` compares an AUTO play that seeks — started there, or sought forwards or backwards — with a play from the chart's start, at the second sought (`snapshotJudgeState`) and at the end.

The plays run on a virtual clock. `engine-clock.ts` reads the time and waits through an `EngineScheduler`, and a test swaps its own in with `setEngineScheduler` (test-only; no entry point exports it). Time then moves only while the play waits, so the suite is deterministic and runs in seconds, and `virtual-clock.test.ts` checks that a replay and an AUTO play reach the same results on the real clock. Run it with `pnpm exec vp test run packages/player-engine/src/core/characterization`. A changed snapshot means the engine's behaviour changed: update the snapshots (`-u`) only in a pull request that means to change that behaviour, and say why there. A refactor leaves them alone.

## Engine options by category

`PlayerOptions` is the union of five category types in [`engine-types.ts`](../packages/player-engine/src/core/engine-types.ts). Every field belongs to exactly one of them; `engine-types.test.ts` fails the type check otherwise. `PlayerPlaySettings` is meant to become the serializable `settings` of a future `play(chart, settings, runtime)` API, and the set a replay must record to reproduce a play. A setting added to it does not compile until [`play-settings-replay.test.ts`](../packages/player-engine/src/core/play-settings-replay.test.ts) says where the replay holds it, or why it does not; the test plays each one and judges its replay again. The options that decide the judging are named in full wherever they are handed over (`resolvePlayerJudging` for a live play's players, `resolveRulesetConfig` for a replay, `JudgeCoreConfig` for the judge core), and every field of `ReplayPlay` has a rule in [`assist-policy.ts`](../packages/player-engine/src/records/assist-policy.ts), so one that is forgotten does not compile either. The table names the main fields of each category; the types have them all.

| Category                                                 | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PlayerPlaySettings`: decides judgments, score or chart  | `auto`, `autoScratch`, `gauge`, `judgeRuleset`, `randomDraws`, `speed`, `startAtSeconds`, `inferBmsLNTypeWhenMissing`, `laneModeExtension`, `playVariant`, `endOnFailure`, `course`                                                                                                                                                                                                                                                                                                                 |
| `PlayerPlayRuntime`: host services, callbacks, live data | `preparedChart`, `keyBoundBGACues`, `createUIRuntime`, `createInputRuntime`, `createAudioSession`, `signal`, `holdAfterChart`, `audioBaseDir`, `onLoadProgress`, `onLoadComplete`, `onHighSpeedChange`, `onTempoChange`, `onResolvedChart`, `onRulesetResolved`, `onLog`, `writeOutput`                                                                                                                                                                                                             |
| `PlayerPlayTuning`: audio, latency and rendering knobs   | `audio`, `volume`, `bgmVolume`, `playVolume`, `compressor`, `compressorThresholdDb`, `compressorRatio`, `compressorAttackMs`, `compressorReleaseMs`, `compressorMakeupDb`, `limiter`, `limiterCeilingDb`, `limiterReleaseMs`, `leadInMs`, `audioOffsetMs`, `audioHeadPaddingMs`, `audioTailSeconds`, `audioLeadMs`, `audioLeadMaxMs`, `audioLeadStepUpMs`, `audioLeadStepDownMs`, `highSpeed`, `uiFPS`, `tui`, `tuiVisibleNotesLimit`, `tuiNoteHeight`, `imageResizeAlgorithm`, `videoBGAStreaming` |
| `PlayerPlayDebug`: diagnostic overrides                  | `judgeWindowMs` (changes judgments), `debugActiveAudio`, `showInvisibleNotes`, `missingSampleToneSeconds`                                                                                                                                                                                                                                                                                                                                                                                           |
| `PlayerPlayRecording`: replay capture and replay         | `recordReplay`, `onReplayRecorded`, `replayInputs`, `replayTempoChanges`, `replayEnd`                                                                                                                                                                                                                                                                                                                                                                                                               |

Borderline fields:

- `auto`, `tui`, `audioTailSeconds` and `showInvisibleNotes` are not read by the engine. Hosts pick `autoPlay` or `manualPlay` themselves, and the replay takes `play.mode` from the judge strategy.
- `preparedChart` carries the chart after lane options. It is the chart, not a setting, and belongs to the `chart` argument of the future API. Until then it sits in the runtime group.
- The options that change the chart (battle, LR2 EXTRA, LR2's generators, EXTRA NOTE, 7 TO 9, and the long-note, mine and scroll modifiers) are play settings, but the prepared chart answers for them: `PreparedPlaybackChartData.modifiers` holds each with the value the chart was prepared with, and the engine, the replay and the views read it there. A host that hands over a prepared chart need not repeat them; the engine refuses a play that names another value. [`core/chart-modifiers.ts`](../packages/player-engine/src/core/chart-modifiers.ts) has the one list of them. An option added to it does not compile until it has a default, a place in the replay and a decision about PRACTICE.
- `audioBaseDir` is a plain string, but it locates the host's files, so it counts as runtime.
- `audioOffsetMs` shifts the judge clock against live key presses, so it can move live judgments. Recorded inputs are already on chart time, so a replay does not need it.
- `highSpeed` only changes scrolling. A host records the speed its lanes drew at in the replay's `play.view`.
- `recordReplay` declares `gauge`, `randomLane`, `dpFlip`, `options` and `view`, which are settings, next to the chart identity (`chartSHA256`, `chartMD5`, `sourceChart`, `chartPath`, `recorder`). `chartPath` tells the play variant of the chart and is not recorded.

What the replay (`ReplayPlay` in [`replay/format.ts`](../packages/player-engine/src/replay/format.ts)) does not record:

- `speed` is recorded as `play.tempo`, and the tempo changes during the play (`{ kind: 'tempo' }` input commands) as `play.tempoChanges`, but a re-simulation does not use them: inputs and judgments are in chart time. Input without release events (a terminal without the kitty keyboard protocol) has its releases inferred (`play-key-inference.ts`: a hold grace after each press, on the playback clock at the starting tempo, `1000 / speed` ms per chart second, so it stays linear in chart time), and the replay records those releases, so a replay and the re-simulations judge such a play as it was judged live ([Input without key releases](./replay.md#input-without-key-releases)).
- `inferBmsLNTypeWhenMissing` is not recorded. `chart.notes` keeps the long notes it produced, but replaying against the source chart needs the same flag.
- `laneModeExtension` and `playVariant` are recorded only as their result, `chart.laneMode`, and as the fingerprint's lane-mode input. Replaying against the source chart needs them to get the same lane mode and, under beatoraja, the same per-mode windows.

Replay fields with no matching option: `play.mode` (the judge strategy), `play.randomLane` and `play.dpFlip` (host lane options, applied through `preparedChart` and declared through `recordReplay`), `play.options` and `play.view` (what the host declares), and `play.end` (an outcome).

Audio implementations are host-provided. `@be-music/player-node-audio` owns the Node session, sample decoding through `audio-sample`, and PCM output through `node-web-audio-api`. The synthesizer sounds of a KaleidBeat `.bmd` chart are rendered to PCM before play by the runtime-neutral `audio-synth`, which `audio-sample` calls in Node and the browser player calls itself ([ADR 0057](./adr/0057-bmd-synthesis.md)). So is the MIDI file a chart names with `#MIDIFILE`; the session hands it to the engine as a background sound of its own ([ADR 0069](./adr/0069-midi-file-background-sound.md)). The engine owns the `AudioSession` contract and passes its resolved chart to the factory; an absent adapter means silent playback. The terminal installs the Node adapter, and the browser installs its Web Audio adapter. Optional diagnostic duration loading is injected too ([ADR 0011](./adr/0011-host-provided-audio.md)).

## Target architecture

This section defines the current package structure. New and moved code follows these layers. See the [architecture decisions](./adr/README.md) for the contracts at each boundary.

```mermaid
flowchart TD
  subgraph data["Data"]
    d["chart-source · chart-model · chart-parser<br/>chart-writer · shared-utils"]
  end
  subgraph domain["Rules and engine — @be-music/player-engine"]
    rules["ruleset · replay<br/>course · records"]
    engine["engine: one play loop<br/>manual · auto · replay"]
  end
  subgraph models["Models"]
    scene["@be-music/player-scene-model"]
    skins["player-skin-sdk · skin-lr2<br/>skin-beatoraja"]
  end
  subgraph presentation["Reusable UI"]
    ui["player-ui (Lit)"]
    wrappers["player-ui-react · player-ui-vue"]
  end

  subgraph web["Web runtime — @be-music/player-browser"]
    sessions["scene sessions"]
    views["family views"]
    hostApi["host API"]
  end
  subgraph hosts["Hosts"]
    player["app-play"]
    tui["player-terminal"]
    nodeaudio["player-node-audio"]
    lb["app-scoreboard"]
    dashboard["app-dashboard"]
  end

  d --> rules --> engine
  rules --> scene --> skins
  engine --> sessions
  scene --> sessions
  skins --> views
  skins --> ui --> views
  ui --> wrappers
  sessions --> hostApi
  views --> hostApi
  hostApi --> player
  engine --> nodeaudio --> tui
  d --> sample["audio-sample"] --> nodeaudio
  d --> synth["audio-synth"] --> sample
  synth --> sessions
  sample --> renderer["chart-audio-renderer"] --> tui
  rules --> lb
  avatar["service-avatar"] --> lb
  cards["service-link-preview"] --> lb
  avatar --> dashboard
```

An arrow points from a layer to a layer built on it. The diagram leaves out the Registry (`app-registry`, `registry-schema`), the other service packages (`worker-play`, `service-auth-client`, `service-notifications`, `service-web-theme`) and `chart-editor`.

- **Rules and engine** (`@be-music/player-engine`). One vocabulary for gauges, clear lamps, BP and the score (`./ruleset`); course runs, the NONSTOP pipeline and the course stage rules (`./course`); best-record merging per judge ruleset (`./records`); the replay format and its simulator (`./replay`) ([ADR 0004](./adr/0004-domain-rules-in-player.md)). The package root is the engine: one play loop with manual, auto and replay judge strategies ([ADR 0003](./adr/0003-one-play-loop.md)). What a host's runtimes exchange with a play, the lanes and what a host shows are the `./signals`, `./lanes` and `./display` entries ([Player spec — Entry points](./player-spec.md#entry-points)).
- **Scene models** (`@be-music/player-scene-model`). What every screen shows and how it behaves, independent of the skin family: the library entries (`LibraryChart`, `LibraryFolder`, `LibraryCourse`), the browse state and its snapshot (`BrowseState`, `BrowseSnapshot`), the play options, the play state (`PlayState`), the play result (`PlayResult`), the course view (`CourseView`) and the system sound sets ([ADR 0002](./adr/0002-scene-model-package.md), [Scene models](./scene-model.md)).
- **Skin models** (`player-skin-sdk`, `skin-lr2`, `skin-beatoraja`). Each parses its skins and maps the scene models to their vocabulary: the Be-Music Skin contract (`@be-music/player-skin-sdk`), one table of LR2-compatible op / number / text / timer ids (`@be-music/skin-lr2/ids`) with the LR2 state resolvers (`@be-music/skin-lr2/state`), and the beatoraja state resolution (`@be-music/skin-beatoraja/scene`).
- **Reusable UI** (`player-ui`, `player-ui-react`, `player-ui-vue`). Lit Web Components receive SDK presentation data and emit operation requests. Native Skin adapts scene frames and actions to these components; React and Vue wrappers expose their properties, events and refs. The UI owns no play loop or audio, and the SDK does not depend on Lit ([Player UI](../packages/player-ui/README.md), [ADR 0013](./adr/0013-player-ui-components.md)).

- **Web runtime** (`@be-music/player-browser`). A scene session (`session/`) owns each screen's behaviour once, for every skin family: chart preparation, RANDOM / FLIP, audio and BGA, engine options, input, endings. A family view (`view/`) only draws the session's frames and returns intents ([ADR 0001](./adr/0001-skin-families-only-draw.md)). The host API (`./host`) makes every screen with `createSelectScene`, `createDecideScene`, `createPlayScene` or `createResultScene` from a family kit, as a `SessionScene` with the one scene lifecycle (`PixiScene`) that `PixiSceneHost` shows. Every sound outside a play's chart goes through one audio service (`./audio`, [ADR 0007](./adr/0007-one-system-audio-context.md)). See [Browser player — Scene sessions and family views](./player-browser-scenes.md#scene-sessions-and-family-views).
- **Hosts.** The web player is a set of services (`services/`) and routes (`app/routes/`: select, decide, play, result, replay, course and NONSTOP) that its composition root (`app/app.ts`) wires together, with one scene router (`app/scene-router.ts`) owning every transition ([ADR 0006](./adr/0006-scene-router.md)). `main.ts` only boots it, and a service imports no UI (`ui/`) or app (`app/`) module ([Browser player — How the player is built](./player-browser-scenes.md#how-the-player-is-built)). The terminal player plays through the engine and its `./signals`, `./lanes` and `./display` entries, and the Scoreboard checks and ranks runs with the rules (`./course`, `./replay`, `./ruleset`).

Rules that keep it cheap to change:

- One concept is defined in one place: a vocabulary type, a rule, a piece of state.
- What differs between skin families is how a scene is drawn and how a model maps to a skin's vocabulary, nothing else.
- Compose parts; do not absorb differences with base-class hooks.
- Rules, engine and models stay runtime-neutral and run in tests without Pixi, the DOM or Node.
- Packages export designed entry points, not their file layout ([ADR 0005](./adr/0005-public-entry-points.md)).
- No source file over 1,500 lines: the [allowlist](#layering-and-size-guards) is empty.

## Layering and size guards

`pnpm run check` enforces these structural rules besides format, lint and types.

- **Runtime-neutral code.** `@be-music/chart-model`, `@be-music/chart-source`, `@be-music/chart-parser`, `@be-music/audio-synth`, `@be-music/registry-schema`, `@be-music/player-scene-model`, `@be-music/skin-lr2`'s `state/`, `@be-music/skin-beatoraja`'s `scene/` and `@be-music/player-engine`'s `core/`, `course/`, `replay/`, `records/` and `ruleset/`, with its `signals`, `lanes` and `display` entries and the modules they gather, run unchanged in the browser and in Node. Oxlint's `no-restricted-imports` and `no-restricted-globals` (configured in [`vite.config.ts`](../vite.config.ts)) reject Node built-in imports (`node:*` and bare names) and DOM / Node-only globals (`window`, `document`, `process`, `Buffer`, …) there. Runtime services come in through adapters instead: `PlayerOptions.createAudioSession` / `createUIRuntime` / `createInputRuntime`, and the parser's [`node-file.ts`](../packages/chart-parser/src/node-file.ts) (`parseChartFile`) and the chart model's [`node-chart-folder.ts`](../packages/chart-model/src/node-chart-folder.ts) (`openChartFolder`), which with the parser CLI and `audio-synth`'s `ffmpeg.ts` are exempt. Tests are exempt too.
- **Deterministic judge.** `core/judge-*.ts`, `core/auto-judge-core.ts`, the lane arrangement (`lane-*.ts`), `ruleset/` and replay re-judging (`replay/replay-judge*.ts`, `replay/replay-conditional-play.ts`, `replay/simulate.ts`, `replay/judgment-timeline.ts`, `replay/rejudge.ts`) additionally may not read `Date` or `performance`, set timers, or call `Math.random`: time and randomness are inputs. The scene models (`@be-music/player-scene-model`) and the LR2 and beatoraja state resolvers (`@be-music/skin-lr2`'s `state/`, `@be-music/skin-beatoraja`'s `scene/`) are held to the same rule: a scene's time comes in as an input.
- **Web runtime layers.** In `@be-music/player-browser`, the same Oxlint rules keep the layers apart ([Layering](./player-browser-scenes.md#layering)): no lower layer (every directory but `host/`, `session/` and `view/`) imports the host, a session or a view, not even a type; a session and a view reach each other and the host only for types, a session uses Pixi only for types, and a view imports nothing of the engine, not even a type; only a session and `runtime/engine-driver.ts` import the engine as values; and only the audio layer, `runtime/`, creates an `AudioContext` or `OfflineAudioContext`. The last two rules cover the web player too.
- **Web player layers.** In the web player, a service (`services/`) imports no `ui/` or `app/` module, not even a type: it takes what it needs of the app as deps ([Browser player — How the player is built](./player-browser-scenes.md#how-the-player-is-built)).
- **File-size budget.** [`scripts/lint/file-size-budget.ts`](../scripts/lint/file-size-budget.ts) fails when a package source file (tests, declarations and fixtures excluded) grows past 1,500 lines. Files that were already larger went on its allowlist, which only warns, and came off it as they were split; the list is empty now, and an allowlisted file that drops under the budget must be taken off it. Run it alone with `pnpm run check:file-size`.
