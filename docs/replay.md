[Japanese version](./replay.ja.md)

# Replay (play history) specification

A Be-Music replay stores the chart as played, the player’s inputs and the settings in effect. The replay simulator uses those facts to reproduce the result or re-judge the play under another ruleset.

<details>
<summary>Table of contents</summary>

- [Related pages](#related-pages)
- [Design principle: an input replay, not a result log](#design-principle-an-input-replay-not-a-result-log)
  - [Input sources](#input-sources)
  - [Judge rank and TOTAL](#judge-rank-and-total)
  - [Rules of the play](#rules-of-the-play)
  - [How the play ended](#how-the-play-ended)
  - [Play options](#play-options)
- [Recording](#recording)
  - [Input without key releases](#input-without-key-releases)
- [Compat rulesets](#compat-rulesets)
- [Re-deriving LR2 / beatoraja / DX Mode results](#re-deriving-lr2--beatoraja--dx-mode-results)
  - [Re-judging under another ruleset](#re-judging-under-another-ruleset)
  - [Fidelity notes](#fidelity-notes)
- [Course replays](#course-replays)
  - [Playing a course replay back](#playing-a-course-replay-back)
- [CLI](#cli)
- [Versioning](#versioning)
- [Effective chart display options](#effective-chart-display-options)
- [Optional bmson zero-total policy](#optional-bmson-zero-total-policy)

</details>

## Related pages

- [Browser replay playback, history, and ghosts](./replay-browser.md)
  - <a name="replay-playback"></a>[Replay playback](./replay-browser.md#replay-playback)
  - <a name="replay-slots"></a>[Replay slots](./replay-browser.md#replay-slots)
  - <a name="ghost"></a>[Ghost](./replay-browser.md#ghost)
  - <a name="what-the-player-saw"></a>[What the player saw](./replay-browser.md#what-the-player-saw)

## Design principle: an input replay, not a result log

The replay format records the information needed to compute judgments again. Its canonical payload has three parts.

1. **`chart`** — the resolved chart that actually scrolled past the player: post-`#RANDOM` control flow, post
   lane-shuffle (RANDOM / MIRROR / S-RANDOM), post DP-flip. Long notes are stored as single objects with a
   `timeUs` / `endTimeUs` pair, mines carry their resolved gauge damage (a KaleidBeat potion is a note of type
   `potion` with its `recovery`; a long note's `lnMode` may be `4`, KaleidBeat's HLN), and the `#TOTAL`,
   `#RANK` and `#DEFEXRANK` are kept as the chart wrote them, value and unit together ([Judge rank and
   TOTAL](#judge-rank-and-total)), so each ruleset can apply its own defaults. `chart.sha256` stamps the
   SHA-256 of the source chart FILE bytes so a log can be matched back to its chart by content, and `chart.md5`
   the MD5 of the same bytes, the key LR2 and LR2IR use. `chart.bmd: true` marks a KaleidBeat `.bmd` chart, so
   that a display can tell its scores apart; it is omitted for every other chart.
   Two Be-Music Fingerprints (`bmfp0:…`, see [fingerprint-spec.md](./fingerprint-spec.md)) identify the chart by
   what is played rather than by the file bytes, so logs of one chart still match after keysound / BGA / metadata
   edits or re-saves, though not after a BMS ↔ bmson conversion. `chart.chartFingerprint` covers every `#RANDOM` / `#SWITCH`
   branch, so every play of one chart shares it whatever it rolled — the key to group plays of a chart.
   `chart.playFingerprint` covers the branches this play rolled. The two are equal for a chart without control
   flow. Lane options (RANDOM / MIRROR / S-RANDOM, DP FLIP) are part of neither — they are recorded in `play`.
   The recorder computes both from the source chart (`recordReplay.sourceChart`, the chart as loaded; the engine
   uses the chart it was given when the host passes none) and `play.randomDraws`, with the chart's path
   (`recordReplay.chartPath`, or its extension in `PlayerOptions.laneModeExtension`) as the lane-mode input. A host
   that resolves `#RANDOM` or rewrites lanes on the chart before handing it to the engine — the browser player
   resolves every chart and the beatoraja scene bakes DP FLIP into it — passes the source chart, or the chart
   fingerprint is omitted and the play fingerprint would describe the host's working copy. Either field is omitted
   when it cannot be computed; logs without them still parse.
   `chart.reversalTimeUs` records the event cutoff and `chart.reversalActivationUs` the update that mirrors judgment and drawing. A stage that ended on the reversing update ends as `complete-at-reversal`, which tells playback to finish at that activation time. An exit after activation ends the play as `quit-after-reversal` and drains the gauge when notes remain outstanding. Charts with negative initial BPM or fractional STOP definitions can produce different timing or fingerprints after this correction.
2. **`inputs`** — every raw key press / release that reached a playable lane, as
   `{ timeUs, action: 'down' | 'up', channels, source }`. `source` is required: it is the `id` of the physical
   input in the play's [input-source table](#input-sources) (`play.inputSources`), and it is authoritative — the judge
   and the simulators key a scratch hold by it (beatoraja's back-spin scratch and scratch LN rules), and hold lanes and
   route ANY KEY presses by it. An event may also carry the physical input in `code` when the host had one (a
   keyboard's `KeyboardEvent.code` such as `'KeyZ'` or `'ShiftLeft'`, or `'touch'` for a touch lane; diagnostic only),
   and `inferred: true` on an `up` the engine inferred because the input reported no releases (a terminal without the
   kitty keyboard protocol): the instant it took the key as let go. `inferred` is diagnostic only; replays and
   simulators read such an `up` like any other. A scratch press may carry `spin: 'cw' | 'ccw'`, the way it turned the
   turntable, for display (a replay's turntable animation); judging reads `source` (see
   [`player-spec.md`](./player-judgment.md#input-sources)). Inputs are never converted into judgments, never assigned
   to a note, and phantom presses (the ones that fire LR2 empty POORs) are kept. They are read by time, and inputs of
   the same microsecond in the order of the list, the order the engine took them in.
3. **`play`** — the settings that affect scoring: mode (manual / auto), auto scratch per side (`autoScratch`), the
   selected gauge (`gauge`), the lane-arrangement options that produced the resolved chart (`randomLane`, `dpFlip`), the
   rules it was judged by ([`rules`](#rules-of-the-play)), the debug judge-window override, how it ended
   ([`end`](#how-the-play-ended)), `endOnFailure` (the play ended the moment its survival gauge emptied), `tempo` (the play tempo, `PlayerOptions.speed`, when it was not 1: the chart, its audio and the clock ran
   `tempo` times as fast; judgments and input times stay in chart time, so a re-simulation ignores it and a replay plays
   back at it; absent = 1, and on a log re-recorded from a replay, whose speed only sets how fast it is re-driven; such a
   practice play is not ranked; it is the tempo at the start, and `tempoChanges` lists `{ timeUs, tempo }` changes
   during the play, any of which other than 1 also makes it practice; a host changes the tempo with the
   `{ kind: 'tempo' }` input command, recorded at the chart time the engine applied it, and a replay follows the changes
   when its host passes them as `PlayerOptions.replayTempoChanges`), `view` and `viewChanges` (what the player saw:
   the hi-speed, the hi-speed fix, the visible time in ms and each side's lane cover as fractions of the lane height —
   `sudden`, `hidden`, `lift` — at the start, then every change in chart time; a host sends changes as
   `{ kind: 'view' }` input commands; judgments do not depend on them, and a replay or ghost reproduces as much of them
   as its viewer picks, `ReplayPlaybackOptions`), `course` for a course stage (its kind, the course's gauge set and judge constraint, and `carryIn`: the
   gauge value, course combo and course max combo the previous stage left), and `randomDraws`: the play's `#RANDOM` /
   `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` outcomes as a `RandomDraws` value (`@be-music/chart-model`), one
   `{ command, range, value }` entry per such line of the chart in file order. They are the
   `PlayerOptions.randomDraws` the engine played with: every host draws once per play (`resolvePlayChart` in
   `@be-music/player-engine`) and hands the same draws to the engine, which records them. With the chart file,
   `resolveBMSControlFlowWithDraws(json, play.randomDraws)` rebuilds the chart that was played (it rejects draws that
   were not drawn for that chart), so a verifier can recompute `chart.playFingerprint`. `parseReplay` rejects an
   entry no control-flow line could have made. It is omitted for charts without control flow.

Judgments, EX-SCORE, combo, and gauge values live only in **`results`**, a cache of what the engine itself judged:
`native` is its result, the 1P player's in a two-player play, and `secondPlayer` the 2P player's. A file may do without
`results`: `resolveReplayNativeResult` then judges the play again under its own ruleset, and gives the same answer. The
results of other rulesets are never stored. Both entries have the same shape: `noteCount` is the ruleset's judgment
count (a charge note counts twice), `djLevel` is always set, `score` only under a ruleset with a money score (LR2),
`gauge.final` is the unrounded gauge value and `gauge.failedMidPlay` marks a survival gauge that hit bottom. The engine
and the simulators reach the same entry for the same inputs. Because the canonical data is the input stream, a later fix
to any ruleset re-scores every previously recorded play without re-recording anything.

Each fact is in one place ([ADR 0076](./adr/0076-replay-one-place.md)). What the rest of the file gives is not written
beside it: the number of notes, the order of the inputs, a default a ruleset fills in. A host that needs the number of
notes asks `countReplayNotes(chart)`, which counts a `#CONDITIONAL` chart with its `#DEFAULT` branches.

`results.*.minePoor` counts LR2 mine hits already included in `judge.poor`. They never consume judgment notes or break combo. Course BP subtracts them from the judged-note count, then includes each hit once as POOR. The live summary and result score carry the same optional field.

`results.*.fullCombo` records whether the play is a full combo where the judgment counts cannot tell, and then decides the lamp; it is absent otherwise. Every note must still be GOOD or better. Two kinds of play carry it. The first is a play with an empty POOR in beatoraja FIVEKEYS/PMS: the engine and simulator derive the verdict from the running combo, so an empty POOR before the first note permits a later full combo. The second is a play of a chart with `#CONDITIONAL` blocks, whose branches may hold more or fewer notes than `noteCount`: the verdict is whether every note the play judges was hit. Course results preserve the verdict and still require the course combo to cover every note played.

`results.*.judgedNotes` counts the notes judged by a play under beatoraja's 9 KEY rule, which charges a note [one miss at most](./player-judgment.md#blank-keystroke-no-candidate--lr2-compatible-empty-poor): a BAD leaves its note to be judged again, and a note that drew its miss goes by without a POOR, so the judgments do not add up to the notes. The BP counts the notes left unjudged against it. It is absent elsewhere.

`results.*.playedNoteCount` records how many judgments a play of a chart with `#CONDITIONAL` blocks had to make: `noteCount` with the notes of the branches taken in place of the `#DEFAULT` ones. A block the play never evaluated counts as its `#DEFAULT` branch, and notes the ruleset does not judge (plugout's AUTO SCRATCH) are left out. The notes left unjudged are counted against it, for the BP and for an LR2 course's clear. It is absent on other charts, which are measured against `noteCount`.

### Input sources

`play.inputSources` (required) lists the physical inputs the play used, numbered by `id` in the order they first
appeared; every input event names one by its `source`. Keyboard keys, controller buttons, touch zones and the two
directions of a turntable share one model (#605, [ADR 0040](./adr/0040-replay-input-sources.md)):

```jsonc
"play": {
  "inputSources": [
    { "id": 0, "kind": "key", "device": "keyboard", "label": "shift-left" },
    { "id": 1, "kind": "key", "device": "keyboard", "label": "ctrl-left" },
    { "id": 2, "kind": "turntable", "device": "controller", "label": "tt", "direction": "up" },
    { "id": 3, "kind": "turntable", "device": "controller", "label": "tt", "direction": "down" },
    { "id": 4, "kind": "button", "device": "touch", "label": "z" }
  ],
  "analogScratch": { "algorithm": "be-music/1", "thresholdTicks": 2, "stopMs": 100 }
}
```

- `kind`: `key` and `button` are digital inputs; `turntable` is one rotation direction of a turntable, and requires a
  `direction` (`up` or `down`). A turntable is always two sources, whether the device reports an axis or two buttons.
- `device` is a coarse class only: `keyboard`, `controller` or `touch`. `label` is a normalised name (lowercase
  printable ASCII without whitespace, at most 32 characters): a keyboard key's first token (`'shift-left'`, `'z'`), a
  touch zone's lane key, or a controller's `b1` / `tt`. Labels never carry device-identifying data.
- `deviceName` (optional) is the device's own name as the host reported it: a browser's `Gamepad.id`, which often
  names the vendor and product ids. It is recorded only when the player opts in (the web player's "Record device names
  in replays", `ReplayRecordingOptions.includeDeviceNames`; off by default), and then goes wherever the replay goes,
  Scoreboard submissions included. Keyboards and touch report none. It is not part of the source's identity and
  judging never reads it, so the same play records the same `inputs` with or without it. A source keeps the name it
  was first seen with: another controller in the same slot later in the play is the same source. The recorder removes
  control characters, trims it and cuts it to 128 characters. No serial is ever recorded.
- Each physical key bound to a lane is its own source: a scratch lane's Shift, Ctrl and Space are three. Each lane's
  touch zone is one.
- `play.analogScratch` (optional) names the versioned algorithm, and its parameters, by which the host turned an analog
  turntable axis into presses and releases, for audit and display. The log records the resulting events, never raw
  axis samples, and the simulators never re-run the algorithm.

`parseReplay` rejects a table with duplicate ids, an unknown `kind` or `device`, a label that is not a normalised name,
a turntable source without a `direction` (or another source with one), a `deviceName` that is empty, longer than 128
characters, has control characters or surrounding spaces, and any input whose `source` the table does not hold. A log without `play.inputSources`, or whose inputs carry no `source`, is rejected rather than guessed. Turning
a source into channels stays the host's job, and `channels` stays authoritative for lane selection.

### Judge rank and TOTAL

`chart.judgeRank` and `chart.total` hold what the chart wrote, as [Be-Music JSON](./json-spec.md) does. A chart that names neither has no value here, and each ruleset applies its own default.

- `judgeRank.rank` is `{ value, unit }`: a `#RANK` has the unit `index`, a bmson `judge_rank` the unit `percent` (100 = NORMAL).
- `judgeRank.defExRank` is the `#DEFEXRANK` of a BMS chart, which can stand beside a `#RANK`. Each ruleset picks which of the two it reads.
- `judgeRank.timeline` lists the `#EXRANKxx` changes, and `judgeRank.stageRanks` the ranks of a [NONSTOP](#course-replays) play's stages.
- `total` is `{ value, unit }`: `absolute` for a `#TOTAL` or the `total` of a v0.21 bmson chart, `percent` for a bmson `total`, a percentage of the ruleset's default.

### Rules of the play

`play.rules` (required) names every rule the play ran on:

```jsonc
"rules": {
  "ruleset": "lr2",
  "versions": { "lr2": "beta3 100201", "beatoraja": "0.9.0", "dx": "0", "plugout": "0" },
  "longNotes": 0
}
```

`ruleset` is the one the live play was judged by. `versions` holds the version of each source's rules, all of them, because a play can run another source's gauge or lane option than its ruleset's own. `longNotes` is the revision of the long-note semantics. [Versioning](#versioning) says what a reader does with other values.

### How the play ended

`play.end` (required) says how the play ended, and when, if the player gave it up:

| `reason`               | The play                                                                                          | `timeUs` |
| ---------------------- | ------------------------------------------------------------------------------------------------- | -------- |
| `complete`             | Ran until its chart was over, or until its gauge emptied under `play.endOnFailure`                | —        |
| `complete-at-reversal` | Was completed by LR2's negative BPM, at `chart.reversalActivationUs`                              | —        |
| `quit`                 | Was given up with ESC                                                                             | required |
| `quit-after-reversal`  | Was left after a negative BPM had frozen it, so the notes left over count as at the end of a play | required |

`timeUs` is the chart time the judge had settled through. Everything due before it was judged and nothing from it on, so re-simulations and replays stop there instead of missing the rest of the chart. A play that was given up did not clear, whatever its gauge stood at (`isReplayGivenUp`).

### Play options

`play` holds each option that decides the judgments or the chart in a field of its own. An option that was off is absent, so there is one way to write it. A value that the 1P and the 2P side each have is `{ p1, p2 }`.

| Field                                    | Value                                                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `autoScratch`                            | `{ p1, p2 }`, required                                                                                                            |
| `gauge`                                  | `{ p1, p2? }`, required. Only a two-player play has a `p2`                                                                        |
| `randomLane`                             | `{ p1?, p2? }`, absent when neither side arranges its lanes                                                                       |
| `judgeAlgorithm`, `customJudge`          | beatoraja's judgment algorithm and CUSTOM JUDGE rates                                                                             |
| `gaugeAutoShift`, `bottomShiftableGauge` | The gauge auto-shift and its lowest gauge                                                                                         |
| `anyKey`                                 | ANY KEY. The `inputs` keep each key's own lane and are routed again on replay                                                     |
| `longNotes`                              | `{ modifier }`, with the `rate` of an ADD modifier                                                                                |
| `longNoteOverride`                       | The [Long Note Override](./play-options-modifiers.md#long-note-override)                                                          |
| `mines`                                  | `{ modifier }`, with the number of mines `removed` by REMOVE                                                                      |
| `scroll`                                 | `{ modifier }`, with `changed` for REMOVE, `section`, `rate` and `timeline` for ADD, `timeline` for SOFTLANDING                   |
| `sevenToNine`                            | `{ pattern, type, thresholdBPM, applied }`                                                                                        |
| `battle`                                 | `{ mode, sourceVariant, tempo, assist: { p1, p2 }, scratch? }`: the battle mode the chart took and the play variant it had before |
| `extraNotes`                             | `{ depth, scratch, changed }`: beatoraja's EXTRA NOTE                                                                             |
| `lr2Extra`, `lr2Mania`, `lr2Gambol`      | LR2's EXTRA MODE `{ level, tempo }`, its four chart generators with their seed, and GAMBOL                                        |

`chart.notes` is the chart after every one of them, so a replay or a simulation never rolls them again. The notes also tell what an option changed:

- a long note an ADD modifier made carries `generatedLongNote: true` (at a very fast tempo it can end in the microsecond it starts in, `endTimeUs` equal to `timeUs`), and a note whose tail LEGACY NOTE or REMOVE took carries `tailRemoved: true` (a note has both when LR2's ADD LONGNOTES gave it another tail, and its NOTES DOUBLE copy has `tailRemoved` alone);
- a copy that NOTES DOUBLE made carries `doubled: true`: under DBLCOPY it can share its source lane and its time with a note COPY mirrored to another lane;
- a generated mine carries `silent: true` with its resolved `damage`, and the `beat` of its row where a very fast tempo puts several rows in its microsecond: EXTRA NOTE fills the cells the mines of each row leave open;
- a moved note carries its `sourceChannel`, and a note the Long Note Override changed its `sourceLNMode`;
- notes that share a source lane and a time are numbered by `alternate`, on all but the first, once a lane option parted them or an option made one of them a long note: LR2's EXTRA MODE can put a sound where a note is, and a very fast tempo several rows in one microsecond. Only their sounds differ, and the replay does not hold those.

The points of `scroll.timeline` are the speeds drawn, in the order of the chart's measures and objects. The first is at 0. A STOP that takes time back can put a point earlier than the one before it, or before 0.

BATTLE-AS, and D-BATTLE without its scratches, play the scratch lane in the background, so `chart.notes` has none of its notes and mines, and no judgment reads them. A playback still needs what was there: EXTRA NOTE chooses the lanes and the sounds of its notes by it, and LR2 sounds `#WAV00` for a mine in the background. When a long-note ADD modifier or a mine option could place some at random, `chart.backgroundNotes` lists the long notes and mines it put there, in the form of `chart.notes` (`type` is `long` or `mine`); an empty list says that it put none. Older replays do not have the field. Their playback leaves out the sounds of the mines and goes by the notes on the keys for EXTRA NOTE, which can fit more than one way: a sound can then differ from the play.

Three values stand in the options because the notes no longer show them: the mines REMOVE took away, whether scroll REMOVE had anything to take out, and whether EXTRA NOTE put a sound on a lane. Each decides an [assist class](./play-options.md#assist-and-record-policy). The Scoreboard compares the first two with the chart ([Verification layers](./scoreboard.md#53-verification-layers)); a play with EXTRA NOTE has another chart, which it does not compare. `chart.headerBPM` and `chart.bpmRange` keep the header BPM and the BPM extrema for the options that classify a chart by its tempo.

`play.options` holds the remaining options the player had picked, under open names. No result depends on them, and it refuses the name of an option that has a field ([What the player saw](./replay-browser.md#what-the-player-saw)).

**Long notes.** A note's `lnMode` is the kind it was played in, and `sourceLNMode` the kind the chart gave it, on the notes the Long Note Override changed. `resolveReplayNoteStatistics` (`@be-music/player-engine/replay`) counts a replay's notes per kind and their judgments three ways: as the chart has them, as they were played, and over the `#CONDITIONAL` branches actually taken. `countReplayNotes` counts note objects; a result's `noteCount` is the number of judgments.

**Two players.** A two-player play (`play.battle.mode: "COUPLE"` or `"TWO-PLAYER"`: LR2 BATTLE, or That-Which-Must-Not-Be-Named two-player play) records both players' presses in one `inputs` stream, each on its own side's channels (`1x` / `2x`). `results.native` is the 1P player's result and `results.secondPlayer` the 2P player's, of the same shape; `play.gauge.p2` is the 2P player's gauge. Re-simulating the log judges each side on its own, as the live play did.

Timestamps are integer microseconds relative to chart zero (the same t = 0 the engine's note timing uses). How fine a recorded input really is depends on the input event's timestamp: browsers coarsen it, less on a cross-origin isolated page such as the deployed player (Chromium: 5 µs, otherwise 100 µs), and the input device's polling (8 ms at 125 Hz, 1 ms at 1000 Hz) usually bounds it first.

The TypeScript types, serializer, and defensive parser live in
[`packages/player-engine/src/replay/format.ts`](../packages/player-engine/src/replay/format.ts) (`@be-music/player-engine/replay`).
The recommended file suffix is `.bmplay.json`.

## Recording

Recording is engine-owned so every host (browser LR2 / beatoraja scenes, and any future TUI adoption) shares one
implementation. `PlayerOptions.onReplayRecorded` enables it: the engine snapshots its prepared chart, records
every judged press (`lane-input`) and release (`kitty-state` release) with `pressedAt`-corrected chart-relative
timestamps — for input without releases, the releases it inferred ([Input without key releases](#input-without-key-releases)) — counts empty POORs for the native cache, and hands the assembled `BeMusicReplay` to the callback right
before `autoPlay` / `manualPlay` resolves — including the ESC (aborted) exit. An ESC once every note is judged is not an abort: the host lets go of `holdAfterChart` early, and the play ends complete as soon as nothing is left to judge. `PlayerOptions.recordReplay` carries
the host-declared settings the engine cannot know (selected gauge, lane-shuffle labels, DP flip, the options of
`play.options`, and the source chart the fingerprints are computed from). The `#RANDOM` / `#SWITCH` draws come from
`PlayerOptions.randomDraws`, which the engine needs anyway.

The engine stamps each press and release as it drains it: the playback clock read then, moved back by the age of the
event's `pressedAt` on the wall clock, and never earlier than the input it drained before. The playback clock follows
the audio clock, which moves a render quantum at a time, while the wall clock moves smoothly, so an input drained just
after another could otherwise read older than it. Inputs reach the engine in the order they happened, so the floor only
takes out that jitter: a short tap no longer records its release before its press.

A press and a release are judged at the instant the replay records for them. An input can reach the engine after a tick
that ran past the input's own instant, and that tick may already have settled a miss, a Hell Charge tick or the end of a
FREE ZONE. The engine keeps what it settled, and judges and records the input one microsecond after the last of those
judgments. If the tick settled nothing in between, the input keeps its own instant. Re-judging therefore applies inputs
and judgments in the order the play did. The input moves by no more than the delay it arrived with, usually a few
milliseconds. Neither reference undoes a settled judgment or waits for a late input: LR2 judges an input at the time of
the loop that polls it
([OpenLR2 `LR2f.cpp` L12613–L12629](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12613-L12629)),
and beatoraja judges it at its own time but never judges a note twice
([`JudgeManager.java` L346–L401](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L346-L401)).

Every log also carries a top-level **`recorder`** that identifies the software that recorded it:
`{ name, version, build, engine, platform }`. The host declares the application fields through
`recordReplay.recorder` (the browser player sends `name: 'be-music-web'`, the player's package version, the short
source commit as `build`, and `platform: 'web'`), and the recorder always fills `engine` with the
`@be-music/player-engine` version that ran the play. The values are self-reported: they help tell which build wrote a log
when a recording bug turns up, and are never a basis for trusting a log.

In the browser player:

- Every play screen (`createPlayScene`) hands the recorded log to `on.finish(result, replay)`, and
  `waitForReplay()` waits for the log of a play that was left.
- The player auto-downloads the log as `<title>-<timestamp>.bmplay.json` when the result scene mounts, controlled by
  the **Auto-download replays** checkbox in the Options dialog's **Library & records** folder (OFF by default). Replay options are latched at chart start
  and cannot change mid-play — the controls are disabled while a chart is playing, and the values in effect when
  the chart started govern that play.

The [Options dialog](./player-browser.md#options-dialog) controls the play settings. [What the player saw](./replay-browser.md#what-the-player-saw) defines the view a replay can reproduce.

### Input without key releases

A terminal without the kitty keyboard protocol sends a key as one press and then, while it is held, as repeated
presses; it never reports a release. The input runtime says before the play whether its input reports releases
(`PlayerInputRuntime.reportsKeyReleases`):

- the browser's input runtime always declares it;
- the TUI declares it once the terminal has answered the kitty keyboard protocol (or Windows' win32-input-mode) in an
  earlier play of the same process;
- otherwise the engine detects it, from the first `kitty-state` command.

A play whose input declares its releases is judged as key-state input from its first key. Otherwise, until the input
reports a release (a `kitty-state` command), the engine infers when each key came up and feeds the judge, and the
replay, ordinary presses and releases:

- a press on a lane that is up is a key going down (a `down`);
- the lane stays down for a grace after each press: 380 ms after the press that hits a long note's head (a terminal's
  repeat delay), 120 ms after any other, in the play's clock at the tempo it started at;
- a press on a lane that is down is the held key repeating when the lane's long note is held, or when it is the key of
  a long note it already let go before that note's end with no note in reach: it keeps the lane down and is not
  recorded; otherwise it is a new press (a key mashed faster than the grace) and is recorded as a `down`;
- a press on a lane that is up that is the key of a long note it already let go, still repeating, is no press at all;
- once a lane's grace lapses with no repeat, its key comes up at that instant: an `up` marked `inferred: true`, judged
  there (the ruleset's release rules, beatoraja's release margin included), whenever the engine notices.

The judge then sees exactly the inputs the log records, so a replay and the re-simulation under the play's ruleset
reach the live play's result (`driver-drift.test.ts` checks long notes in every mode, key repeat, mashing and mines
under each ruleset). The judge itself takes key-state input only: a lane is down from its press to its release.

A log recorded from such input carries its
releases, and the live play, its replay and the simulators agree.

## Compat rulesets

**The player has no judge logic of its own.** Every live play runs under one of four compat rulesets —
`'lr2'` (the default), `'beatoraja'`, `'dx'`, or `'plugout'` ([ADR 0044](./adr/0044-plugout-ruleset.md)) — selected with `PlayerOptions.judgeRuleset`, and the ruleset
owns the whole decision surface:

- judge windows, signed and per context (key vs scratch, note vs long-note end), including LR2's `#EXRANKxx`
  timeline
- which note a press resolves against (`lowest` / `combo` / `duration` / `score`) and LR2's forward tap re-judge chain
- how a long note's head, tail and gauge ticks are judged. The kind itself (LN, CN, HCN or HLN) is the chart's, under
  every ruleset ([ADR 0063](./adr/0063-long-note-kinds.md))
- the empty-POOR window and whether it breaks the combo
- the gauge line-up and its curve, TOTAL default, guts softening, and clear rule
- the score formula and the EX-SCORE denominator

The same tables drive the live engine and the replay simulator, and an equivalence suite
([`equivalence.test.ts`](../packages/player-engine/src/replay/equivalence.test.ts)) replays one recorded input stream
through both and requires them to agree judge for judge. The selected ruleset is recorded as `play.rules.ruleset`
and replays re-apply it automatically.

Gauge selection is separate (`PlayerOptions.gauge`) and spelled in LR2's names — `GROOVE` / `EASY` / `HARD` /
`DEATH` — which each ruleset maps onto its own line-up (`GROOVE` is beatoraja's `NORMAL`, `DEATH` its `HAZARD`.
That-Which-Must-Not-Be-Named has no HAZARD, so a bare `DEATH` is rejected outside a course).

`bms-player` exposes both as `--ruleset <lr2|beatoraja|dx|plugout>` and
`--gauge <GROOVE|EASY|HARD|DEATH|DEATH-CORRECTED>`, or `--gauge <source>:<NAME>` for one source's gauge (`lr2:HARD`).

## Re-deriving LR2 / beatoraja / DX Mode results

`simulateReplay(replay, { ruleset })` (from `@be-music/player-engine/replay`) replays the input stream through one
ruleset; `simulateReplayRulesets(replay)` runs all four. The table leaves out `plugout`, whose rules [ADR 0044](./adr/0044-plugout-ruleset.md) lists. Each ruleset differs in judge windows, note selection,
long-note semantics, empty-POOR behavior, and gauge tables — the constants are documented per source in
[`packages/player-engine/src/ruleset/definitions.ts`](../packages/player-engine/src/ruleset/definitions.ts):

| aspect                  | LR2 (`lr2/0`)                                     | beatoraja (`beatoraja/0`)                                                  | DX Mode (`dx/0`)                                                       |
| ----------------------- | ------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| source                  | lr2oraja / OpenLR2                                | beatoraja master                                                           | community measurements (https://iidx.org)                              |
| windows (NORMAL-rank)   | ±18/±40/±100/±200 ms                              | ±15/±45/±112.5/late 210 · early 165 ms (7K, judgerank 75 %)                | ±16.67/±33.33/±116.67/±250 ms                                          |
| rank scaling            | LR2 anchor interpolation, BAD fixed               | linear × judgerank, MS fixed                                               | none                                                                   |
| note selection          | Lowest + multi-BAD chain                          | Combo (default; duration / lowest selectable, score in the simulator only) | Lowest                                                                 |
| long notes              | the note's own kind (LN, CN, HCN or HLN)          | the same                                                                   | the same                                                               |
| empty POOR window       | early-only 1000 ms                                | late 150 / early 500 ms (7K)                                               | unmeasured — beatoraja window used                                     |
| CN release window       | PGREAT inside the GOOD window, BAD to ±200 ms     | per-mode long-note end table                                               | only PGREAT inside ±200 ms, BAD to +220 / −280 ms (bounds provisional) |
| empty POOR breaks combo | no                                                | 5K / PMS only                                                              | no                                                                     |
| misses per note         | any number                                        | any number; PMS one, and a BAD leaves its note                             | any number                                                             |
| money score             | `(4·PG + 2·GR + GD) × 50000 / notes`              | —                                                                          | — (abolished in BISTROVER)                                             |
| gauges                  | lr2oraja LR2 tables (death 2 %, guts < 32 % ×0.6) | beatoraja native tables                                                    | https://iidx.org tables (a-value recovery, ≤ 30 % half damage on HARD) |

EX-SCORE is PGREAT × 2 + GREAT × 1 everywhere; DJ LEVEL uses the That-Which-Must-Not-Be-Named ninths table. A CN or HCN
counts its head and tail as two judgment notes under every ruleset, an LN or HLN as one (`result.noteCount` reports each ruleset's denominator).

### Re-judging under another ruleset

`simulateReplay` judges whatever it is given. `rejudgeReplay(replay, { ruleset })` (`rejudgeReplayRulesets` for
several rulesets, `rejudgeCourseReplay` for a course replay) applies [ADR 0019](./adr/0019-source-qualified-option-values.md)'s rules
first and answers one of three outcomes; the Scoreboard and `bms-replay` use it.

```mermaid
flowchart TD
  replay["Replay, target ruleset"] --> readable{"Target reads it?"}
  readable -->|no| skipped["not-simulated + reason"]
  readable -->|yes| failed{"Played run ended on failure?"}
  failed -->|no| full["simulated"]
  failed -->|yes| cut["Judge up to the failure"]
  cut --> survives{"Target gauge survives?"}
  survives -->|no| full
  survives -->|yes| truncated["truncated"]
```

- **not-simulated**, with a reason (`findReplayNotSimulatedReason`): `gauge` when the bare gauge is not one the target
  defines (`P-ATTACK` under beatoraja, `EX-HARD` or `ASSIST-EASY` under LR2, `DEATH` under DX Mode outside a course); it is
  never mapped to a lookalike. `DEATH-CORRECTED` is defined where `DEATH` is, and read as it. `custom-judge` when the replay used CUSTOM JUDGE, which stays beatoraja's. Gauge
  auto-shift is no reason: it is carried, along the target's own gauge ladder ([Play options](./play-options-modifiers.md#gauge-auto-shift)).
  `gauge` also when the play may have stopped where its gauge emptied (`play.endOnFailure`) and its own ruleset does not
  define that gauge, since where it stopped cannot be told. Each target uses a source-qualified gauge (`play.gauge.p1: "lr2:P-ATTACK"`) with its
  own ladder and course gauges, and reports the source in `gauge.source` ([ADR 0019](./adr/0019-source-qualified-option-values.md)).
- **truncated**: the play ended where its survival gauge emptied (`play.endOnFailure`), and the target's gauge would have
  survived that point. The run is judged only up to it (`stoppedAtUs`, where the played ruleset's gauge emptied): no input
  is synthesized and no later note is missed. A course is truncated the same way when its played run stopped at a failed
  stage the target's gauge survives, and when it stopped at a stage given up that the target's course gauge goes on past
  (LR2's, [Courses — Ending on failure](./course.md#ending-on-failure)). A course re-simulated under a target whose gauge
  ends the run there stops at that stage. A truncated result is not ranked.
- **simulated**: everything else, including a target whose gauge empties by the same point.

`SimulateReplayOptions.onFailure` hears the chart time of the judgment that first empties a survival gauge. Tracked in [#933](https://github.com/nulltask/be-music/issues/933).

### Fidelity notes

- The LR2 ruleset follows lr2oraja, cross-checked against the OpenLR2 transcription; where the two disagree on the
  missed-POOR threshold for LN heads, the lr2oraja behavior is used. The DEATH gauge follows LR2 itself (no recovery,
  an empty POOR costs nothing), not lr2oraja's beatoraja-derived `HAZARD_LR2` table.
- That-Which-Must-Not-Be-Named internals are not public. The judge windows, gauge tables, and DJ LEVEL boundaries are current community
  consensus [C]; the empty-POOR window and CN release windows are unmeasured and provisional: they borrow beatoraja's
  miss window and SEVENKEYS long-note end windows, which are evidence of beatoraja [V], not of this game ([#1189](https://github.com/nulltask/be-music/issues/1189)),
  and the HCN gauge tick uses a fixed 200 ms interval instead of That-Which-Must-Not-Be-Named's measured 16th-note interval. Expect
  close — not bit-exact — reproduction.
- beatoraja uses separate FIVEKEYS, SEVENKEYS, PMS and KEYBOARD gauge tables and mode-specific default TOTAL. Engine frames carry raw gauge bounds, including PMS maximum 120; replay `gauge.final` and result gauges are percentages of that maximum. PMS's one-empty-POOR-per-note rule remains unmodeled.
- Because the replay stores the resolved chart, `#RANDOM` and lane-shuffle differences between players never
  affect re-simulation.
- A play from input without key releases records the releases the engine inferred ([Input without key
  releases](#input-without-key-releases)), so it replays and re-simulates as it was judged.

## Course replays

A course run is recorded as one **course replay** (`format: 'be-music-course-replay'`, `*.bmcourse.json`). It holds the course (`name`, `kind`, `constraints`, `trophies`, and `release: false` for a course whose runs must not be ranked) and one entry per stage, in order:

- a stage the run reached is `{ played: true, replay }`, that stage's own complete replay. Its `play.course` carries the course kind and constraints and `carryIn`, the state the previous stage left, so `extractCourseStage(log, index)` returns a log that replays and re-simulates on its own;
- a stage the run never reached (after a failed one) is `{ played: false, facts }`: the chart facts a ruleset needs to count its notes, and, when known, the chart's file hashes (`sha256`, `md5`) and its chart fingerprint (`chartFingerprint`, as a played stage's `chart.chartFingerprint` would be). The fingerprint is optional, so older logs still parse, but a run without it cannot be keyed or ranked.

```mermaid
flowchart TD
  log["course replay"] --> s1["stages[0]: played<br/>stage replay"]
  log --> s2["stages[1]: played<br/>stage replay (carryIn)"]
  log --> s3["stages[2]: not reached<br/>chart facts"]
  s2 -->|extractCourseStage| single["single-chart replay"]
```

`simulateCourseReplay(log, { ruleset })` re-derives the course result. Each stage after the first starts from the state the **simulated** previous stage left (under gauge auto-shift, every gauge of the ladder), not the recorded `carryIn`, and the course stops at the first stage whose gauge emptied, as the live run did. A stage given up with ESC (`play.end`) fails the course whatever its gauge, as LR2 records a run given up mid-course. The result (`ReplayCourseResult`) sums the stages played: judgments, fast / slow, EX-SCORE. It counts notes over every stage, adds every note the run never judged to the BP (`missCount`), takes the course-wide max combo and the last stage's gauge, and resolves the course lamp and the trophy (see [Courses and dan certification](./course.md)). `createCourseReplay` assembles the log from the stage logs a host recorded and caches the engine's own course result as `results.native`, lamped under the judge ruleset the stages were played on; `resolveCourseReplayNativeResult` judges the run again when a file has none. `resolveCoursePlayedRuleset(log)` names that ruleset (a NONSTOP run's is its stitched play's), or `undefined` when the stages differ: the Scoreboard ranks the run under it and a host keeps the run's best record under it. A single result's lamp is `resolveRulesetResultLamp(result, ruleset)`, and the lamps, the course lamp rule and BP are the vocabulary of `@be-music/player-engine/ruleset` (`resolveClearLamp`, `resolveCourseClearLamp`, `resolveMissCount`).

**Course identity.** `computeCourseFingerprint({ kind, constraints, stageChartFingerprints })` keys a course as `bmcourse0:<sha256>` ([fingerprint-spec.md §8](./fingerprint-spec.md#8-course-fingerprint)) over its kind, its constraints (normalized as `normalizeCourseConstraints` reads them, then sorted) and its stages' chart fingerprints in order; a NONSTOP course also adds its connections between the stages (the one listed after the last stage joins nothing and is dropped) and its placement mode (`intended` or `lr2`), since they decide the stitched chart that is played. The name and the trophies are left out. So the same course read from a `.lr2crs`, a beatoraja course file or a difficulty table gets one key whenever its charts match, and a random course, once drawn, is keyed like a fixed one. `computeCourseReplayFingerprint(log)` reads the stage fingerprints from the log (played and unreached stages alike, so failed runs are keyed too) and is `undefined` when one is missing. `checkCourseReplayEligibility(log)` is the course counterpart of `checkReplayEligibility`: every played stage must pass the single-play check (being a course stage of this course kind is required here, not refused), the played stages must come first, and the assists of every stage flag the run. Only the last played stage may be aborted: that is a run given up with ESC, which counts as a failed one.

**NONSTOP runs.** An LR2 NONSTOP course is played as one stitched chart (see [Courses and dan certification](./course.md#nonstop-courses)), so its course replay has `nonstop` in place of `stages`; a file with both is refused. `buildNonstopCourseReplay` (`@be-music/player-engine/course`) writes it from the stitched play:

- `nonstop.replay`: the play of the stitched chart, as recorded. It is the only play in the file, and `simulateCourseReplay` takes the course result from it: its judgments, gauge and max combo, with BP counting every note it never judged.
- `nonstop.connections` and `nonstop.placement`: how the chart was stitched.
- `nonstop.stitch`: the version of the stitching rules the chart was built by (`NONSTOP_STITCH_VERSION`), so the stitched chart is rebuilt the same way after the rules change. Rules the reader does not have refuse the replay. It is not part of the course fingerprint: a fix to the stitching keeps the course's board.
- `nonstop.stages`: one entry per stage of the course. It names the stage's `chart` (hashes, chart fingerprint, title and the like) and says where the stage sat in the play (`offsetUs`, its window `windowStartUs` / `windowEndUs`, its FIT `rate`), and which `#RANDOM` / `#SWITCH` draws its chart was resolved with before stitching (`randomDraws`, as `play.randomDraws` records a single play's; absent for a chart without control flow). With the stage charts, the draws rebuild the stitched chart.
- `nonstop.noteStages`: the stage of each note of the play, in the order of `chart.notes` (`resolveNonstopNoteStages` reads it from the stitched chart's per-stage keys). Notes of two stages at one time are told apart by their lanes.

```mermaid
flowchart TD
  course["course replay"] --> kind{"NONSTOP?"}
  kind -->|no| stages["stages: a replay per stage"]
  kind -->|yes| nonstop["nonstop.replay: the one play"]
  nonstop --> split["splitNonstopReplay"]
  split --> cut["a replay per stage, made when needed"]
```

`splitNonstopReplay` cuts a reached stage out of the play when a reader wants it alone, and `listCourseStageReplays` lists the stages of either kind of course. The stage results of a NONSTOP course are those of the cut stages, judged under the target ruleset with the state its own play carried in. In a stage cut out:

- its notes and every other time in it (inputs, judge rank changes, an LR2 reversal, changes of options, view and tempo) count from the stage's own zero, at the FIT-stretched speed it was played at (`play.course.rate` records the stretch);
- a press goes to the stage of the nearest note on its lanes, and a release with its press. A press after an LR2 reversal goes by the time it was judged at;
- `play.options`, `play.view` and `play.tempo` are what was in force when the stage's window began, and their changes are those made in the window;
- `play.randomDraws` are the draws its own chart was resolved with (`nonstop.stages`);
- `play.course.carryIn` is the state the stitched play was in when the stage began (the play simulated up to the stage's window);
- `play.course.gaugeNotes` is the whole play's note counts, by kind of note. The play ran on one gauge, and the values of that gauge, such as LR2's HARD damage, come from these counts and not from the stage's own.

- its `chart.chartFingerprint` names the stage's chart, as an unreached stage's `chartFingerprint` does, so the course is keyed like any other.

So `extractCourseStage` gives a single-chart log that replays on its own for either kind of course; at the seams its judgments can differ from the stitched play.

`checkCourseReplayEligibility` checks a NONSTOP run on its stitched play: it must pass the single-play check (auto play is refused; an ESC abort is a failed run), and carry `play.course.kind: 'nonstop'`. Every stage in `nonstop.stages` must name its chart. The result carries the stitched play's fingerprints as `nonstop`, and `stages` is empty: the stages were not played on their own, so a verifier rebuilds them from their charts (`prepareNonstopCourse` with the recorded draws, the course's constraints and the recorded connections, placement and stitching rules, then `resolveNonstopRun`; see [Courses and dan certification](./course.md#nonstop-courses) and [Scoreboard design](./scoreboard.md#61-course-rankings)).

NONSTOP replays rebuild each FREE ZONE as one scoring unit.

Mixed bmson NONSTOP replays also accept `table: "bmson"` (raw `judge_rank`) and `table: "bms-exrank"` (raw `#DEFEXRANK`) in `chart.judgeRank.stageRanks`, with an initial entry at time zero. LR2 and beatoraja judge by the stage ranks of every NONSTOP replay, BMS or bmson. NONSTOP replays also carry `table: "bms-exrank-change"`, a stage's own `#EXRANKxx` change (channel `A0`, `#DEFEXRANK` units), which only LR2 applies, as for a chart alone. `chart.sourceFormat` is `bms`, `bmson` or `lrx`; an LRX chart reads its rank and TOTAL as a BMS chart does. A note marked `uncounted: true` is an LRX chain note that starts its lane: every ruleset judges it, and only `plugout` leaves it out of the note count, as plugout does.

### Playing a course replay back

Dropping a `*.bmcourse.json` file onto the browser player (or picking it with **Open files**) plays the recorded run back as its course, as LR2 and beatoraja replay a course. LR2 beta3 starts one by holding the start key on a course bar for more than two seconds, or with skin button type 19 (OpenLR2 `LR2f.cpp` L11930-L11968, L10300-L10306); beatoraja with its REPLAY key and a replay slot. Here the file is the entry point; the playback takes a parsed log, so a course replay loaded from elsewhere (the Scoreboard) can start it the same way.

```mermaid
flowchart TD
  drop["drop *.bmcourse.json"] --> match{"every stage chart loaded?"}
  match -->|no| dialog["list the missing charts"]
  match -->|yes| kind{"NONSTOP?"}
  kind -->|no| stage["play the next stage's replay"]
  stage --> result["stage result"]
  result --> stop{"run stopped here?"}
  stop -->|no| stage
  stop -->|yes| course["course result"]
  kind -->|yes| stitched["stitch as recorded, play nonstop.replay"]
  stitched --> nonstop["NONSTOP result"]
```

- **Every stage chart must be loaded.** Each stage is matched against the library by the chart it names (`listCourseReplayStageCharts`, `matchesCourseReplayStageChart`): SHA-256 when it names one, else MD5, else the chart fingerprint. A stage reached or not counts the same, as LR2's `coursePlayable` and beatoraja's `MusicSelector` (433-437) refuse a course replay with a stage chart missing. When one is missing, a dialog lists them and nothing starts.
- **The stages play in order**, each from its own replay with the state it carried in (`play.course.carryIn`), through the live course flow: the course's decide screen, then each stage's result, then the course result. LR2 skips a stage result only for AUTO (`Main.cpp` M1280-M1310, M1376-M1379), not for a replay, and beatoraja shows each stage's `MusicResult` (179-212) before its `CourseResult`. An AUTO-played stage's result is skipped as a live AUTO run skips it.
- **The run stops where the recorded run stopped** (`planCourseReplayPlayback`): it goes on after a stage when the log holds the play of the next one, and ends after the last stage played. Neither the recorded results nor the course gauge's rule is asked again. A stage given up shows its result as FAILED, or none, as the live run did ([course.md](course.md#ending-on-failure)). The course result is the engine's own, or, in a file without `results`, the run judged again.
- **A NONSTOP run plays as one chart**, as LR2 replays a NONSTOP course (`LR2f.cpp` L18116-L18117, `Main.cpp` M806): the course is stitched again as recorded (`nonstop.placement`, `nonstop.stitch` and each stage's `randomDraws`) and `nonstop.replay` plays on it.
- **Nothing is kept.** A course replay updates no stage or course best, lamp, trophy or play count, saves no replay and submits nothing to the Scoreboard, as LR2's course-result save returns early for a replay (`LR2f.cpp` L9599). beatoraja's `CourseResult.updateScoreDatabase` writes with no mode guard, so a course replay there bumps play and clear counts; Be-Music does not follow it.
- **The results say they are a replay.** A replay's play and every result it leads to (each stage's, the course's or the NONSTOP run's) carry `PlayResult.fromReplay`, and the LR2 skin lights REPLAY PLAYING (op 84) instead of REPLAY OFF (op 82) on the play and result screens, as LR2 keeps op 84 on for the whole replay (`LR2f.cpp` L4740-L4741).
- ESC during the playback stops it and goes back to the select screen, as ESC stops a dropped replay; F5 or R on a NONSTOP replay plays it again. Once every note of the stage (of the stitched chart, on a NONSTOP replay) is judged, ESC finishes the stage instead, as it does in a live play: the run goes on to its next stage or its result.

## CLI

`@be-music/player-terminal` ships a second binary, `bms-replay`:

```bash
pnpm replay -- results/Song-2026-08-17T10-00-00-000Z.bmplay.json
```

```
RULESET        EX     RATE     DJ   PG     GR     GD    BD    PR    EPR   FAST   SLOW   COMBO  SCORE   GAUGE
be-music/native 1180  83.10%  AA   ...
lr2/0          1180   83.10%   AA   ...                                          ...    140000  96.0% GROOVE CLEAR
beatoraja/0    1174   82.68%   AA   ...
DX Mode/0         1102   77.61%   AA   ...
```

Options: `--ruleset=lr2,beatoraja,dx,plugout|all`, `--gauge=<id>` (ruleset-scoped gauge override),
`--algorithm=combo|duration|lowest|score` (beatoraja note selection), `--json`.

## Versioning

A replay is written as `format: "be-music-replay"`, `version: "0.0.0"`, a [semantic version](https://semver.org/) as in Be-Music JSON. Major version `0` is the development version: the format may change incompatibly without the number moving. `parseReplay` therefore checks the complete shape besides the number, and refuses a replay it cannot read instead of guessing. [Versioning and migration](./versioning.md) gives the first stable number of each version below and how a change to it is migrated.

| Field                                                          | Now          | What it names                                                                                                                      |
| -------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                                      | `"0.0.0"`    | The format of a replay or a course replay                                                                                          |
| `play.rules.versions`                                          | see above    | The version of each source's rules: LR2's and beatoraja's release, and `"0"` for `dx` and `plugout`, which have no release to name |
| `play.rules.longNotes`                                         | `0`          | Each note's `lnMode` is the kind it was judged as, under every ruleset ([ADR 0063](./adr/0063-long-note-kinds.md))                 |
| `nonstop.stitch`                                               | `0`          | The rules that stitched a NONSTOP course ([Course replays](#course-replays))                                                       |
| `chart.chartOptions.version`, `chart.chartPlayOptions.version` | `0`          | The option programs of the chart ([Effective chart display options](#effective-chart-display-options))                             |
| `results.*.ruleset`                                            | `lr2/0` etc. | The revision of the ruleset that computed the result                                                                               |

A replay that lacks one of these fields where its play needs it, or holds another value in any but the last, is refused. This includes every replay recorded before all versions became `0` ([ADR 0072](./adr/0072-versions-start-at-zero.md)) and every one with the number `0` instead of `"0.0.0"` ([ADR 0076](./adr/0076-replay-one-place.md)). The player says that the file cannot be read, and the Scoreboard refuses it as a submission. Neither deletes it.

A replay or a course replay that holds a field its reader does not know is refused in the same way, since the build that wrote the field may have judged by it ([ADR 0075](./adr/0075-replay-unknown-fields.md)). The error names the field by its path: `play.customJudgment: unknown field`. So is a value the reader does not know, such as an unknown lane, lane mode or lane option, or a `true` written as `"yes"`. Only the names in `play.options` and `play.optionChanges[].values` are open. A new field therefore needs a reader that knows it before a player writes it.

Only the current revision of each ruleset is implemented. Replaying and re-simulating never read the cached result: they apply the current rules. While a ruleset is at `/0` its rules may change between releases, so a result cached by one release can differ from what a later one computes. The cache is never authoritative.

### What re-judging follows

Re-judging reaches the result of the live play when the ruleset is the played one. These rules are easy to miss when a simulator is written from the format alone.

- **Mines.** Under `lr2` a mine goes off on a key-down strictly ahead of it within the GREAT window or while a held key crosses it, and counts one POOR/BP. `dx`, which has no mines, imports LR2's policy on its own GREAT window. Under `beatoraja` a mine goes off only when a key is down as it crosses. A play leaves out a mine on a note or inside a long note, and all but one of several mines at one position ([player spec — Landmines](./player-spec.md#landmines)).
- **Negative BPM.** Inputs past the reversal are judged on the mirrored clock, mines there stay frozen with any still behind a note at the reversal, the gauge ticks of an HCN or HLN stop at the reversal, and a run left with notes unjudged is FAILED. Under `beatoraja` the margin of a long-note release runs on past the reversal, and one still running when the play ends there is settled.
- **Judge rank.** Each ruleset resolves its windows from the rank as the chart wrote it ([Judge rank and TOTAL](#judge-rank-and-total)). Under `lr2`, a BMS chart's `#DEFEXRANK` (`chart.judgeRank.defExRank`) and `#EXRANKxx` scale the `#RANK 2` windows. `resolveJudgeRankPercent` gives one percentage for a display; no ruleset judges by it.
- **DEATH.** Under `lr2` the DEATH gauge does not recover, and an empty POOR costs nothing.
- **Presses near mines** (`lr2`, `dx`, `plugout`). A lane takes its objects one at a time: while a mine is the lane's next object a press goes to it alone, and a mine behind an unjudged note waits for it ([Landmines](./player-spec.md#landmines)).
- **Empty POORs** (`lr2`, `plugout`). An empty POOR is about the lane's next unjudged note alone, and under `lr2` that note has to be less than a second ahead.
- **BADs that go on** (`lr2`). A BAD passes its press on to the lane's next object in the BAD window, an LN or a mine included ([multi-BAD](./player-judgment.md#blank-keystroke-no-candidate--lr2-compatible-empty-poor)).
- **One miss per note on 9 KEY** (`beatoraja`). A note draws one miss at most, as beatoraja's `JudgeProperty.PMS` has it ([empty POOR](./player-judgment.md#blank-keystroke-no-candidate--lr2-compatible-empty-poor)).
- **An LN let go early** (`beatoraja`). A release judged `GOOD` or better settles the LN when its tail passes, and pressing the lane again before then takes it back. A `BAD` still in its release margin at the tail is a `BAD`.
- **EX-HARD on 5 and 10 keys** (`beatoraja`, and `beatoraja:EX-HARD` under every ruleset). It loses 10 / 20 / 10 whatever the chart.
- **BATTLE AS** counts as ASSIST under every ruleset.
- **Scratch lanes held by two keys** (`lr2`, `dx`, `plugout`). A scratch lane comes up when the last of its keys does, as LR2 reads the turntable's two directions as one button.
- **Notes a long note covers.** A play leaves out a note that starts inside a long note of its lane or at its end ([player spec — Duplicate notes](./player-spec.md#duplicate-notes)).
- **Two notes in one cell.** LR2's EXTRA MODE can put two notes on one lane at one time. A press goes to the one that `chart.notes` lists first, and a replay lists them in the order the play judged them in. A play with `#CONDITIONAL` blocks judges and lists a long note before a tap.
- **Lane mode.** Mines and invisible notes count when the lane mode is chosen between 5, 7, 10 and 14 KEY ([BMS spec](./bms-spec.md)). `chart.laneMode` says which mode the play ran in, and re-judging uses that mode.
- **Courses on BEST CLEAR and SELECT TO UNDER.** Every gauge of the auto-shift ladder is carried into the next stage with its own value, and so it is in the `carryIn` of a stage cut out of a NONSTOP play.
- **Stages cut out of a NONSTOP play.** The values of the gauge follow from the note count of the whole play (`play.course.gaugeNotes`).

Plays of charts with KaleidBeat `#CONDITIONAL` blocks add these:

- **Note count and TOTAL.** They count only the `#DEFAULT` branches. A live `plugout` play with AUTO SCRATCH also takes only the scratch notes of those branches out of the note count.
- **Full combo.** The play is one when every note it judges is GOOD or better.
- **BP and the clear of an LR2 course.** They count the notes left unjudged against the notes of the branches taken (`playedNoteCount`).
- **Score.** LR2's money score stops at 200000 when a longer branch gives more hits than the note count.
- **Two players.** Each player takes the branches by their own values, `RATE` by the notes of their own side, and re-judging follows the branches recorded for each.
- **Presses shortly before a block.** An empty POOR is charged at the press, against the notes on the lane then. Re-judging reads what the press had ahead of it from `undecided` and `movedAtUs`: a note recorded nearer to the press than `undecided.noteTimeUs`, or its lane's time in `undecided.noteTimesUs`, came to the lane only at the block.
- **Presses that waited for a block.** They are judged after the judgments made meanwhile on other lanes. A block can decide a note that its branches do not hold: one of another block at the same place on the lane, or one that a long-note object of the block joins to another. `decidingBlock` names that block on the note, also when the branch taken changed nothing about it. A moved note, whose tag names the block that moved it, has it too. An ANY KEY press that waited gets its lane only then, also when it waited for a note or mine of the lane it was heading for. For ANY KEY, `STRICTMINE` and the BADs LR2 carries on, a note that a block moved or took away is found where it stood at each press (`arrangedNotes`).
- **Notes outside the blocks.** The replay records the notes in play where a branch replaces a note outside its block or ends a long note begun outside it. The `conditional` of a note names the block that brought it into play or left it out for good, which need not be the one whose branch holds it. Blocks are recorded in the order of their positions.

## Effective chart display options

Optional `chart.chartOptions` records the effective display program accepted during the original play. It is `{ version: 0, initial: { hiSpeed? }, cues: [{ timeUs, state: { hiSpeed? } }] }`. Each cue is a complete authored state, and an empty state releases compulsory speed to the saved user view. Times are nondecreasing nonnegative safe integer microseconds. HI-SPEED must be finite and within 0.25–100; unknown versions or state fields are rejected. The other optional state fields are `hidden`, `changeHS`, `crazySize` and `crazyWave`, each one of the IDs listed in [ADR 0032](./adr/0032-chart-authored-visual-families.md) (for example `{ hidden: 'SUDDEN', changeHS: 'ACCEL' }`). `hidden` also takes `M-SUDDEN`, and `crazyWave` `YWAVE`, `YWAVE2`, `XYWAVE`, `XYWAVE2`, `3DWAVE` and `3DWAVE2`. The fields `crazyColor`, `crazySpin`, `crazyClone`, `crazyLine`, `crazyJudge`, `crazyDark` and `crazyReverse` hold the other CRAZY options ([ADR 0036](./adr/0036-chart-authored-skin-level-options.md)), and `bgaMode` (`0`, `1` or `2`) holds BGAMODE. The height of the SUDDEN+ cover the player moves under M-SUDDEN is recorded in `play.view` like any cover change.

Optional `chart.chartPlayOptions` records the chart-authored gameplay options the play ran with: `{ version: 0, options: { random?, judge?, hellJudge?, addMine?, notes?, strictMine?, baseSpeed? } }`, with `random` one of `MIRROR`, `RANDOM`, `RANDOM+`, `ALL`, `ALL+`, `judge` `GOOD2BAD` or `GREAT2BAD`, and `notes` `DOUBLE`, `COPY` or `DBLCOPY`. `strictMine` is `true` for a chart that declares KaleidBeat's `#OPTION STRICTMINE`: every simulation then runs the key-press leg of the mine rule, for potions too. `baseSpeed` (1.2, 1.5 or 2) is the standard playback rate the chart sets. `judge`, `hellJudge`, `addMine` and `notes` are read as nanasigroove 1.552 plays them. The program holds only what took effect: a course stage leaves out a NOTES COPY, so its program has no `notes` (or `DOUBLE` for a DBLCOPY). A copied chart's `chart.laneMode` is its double-play mode, and playback converts the notes again with the recorded `notes` ([ADR 0035](./adr/0035-chart-authored-notes-options.md)). The arranged and mined notes are already in `chart.notes`; simulations apply the recorded judge modifiers and never recompile the source. A replay without the field ran on none of these options. Unknown versions, fields or values are rejected. See [ADR 0033](./adr/0033-chart-authored-gameplay-options.md).

A judged FREE ZONE (KaleidBeat's `SF`–`SI` objects) is recorded in `chart.notes` as the `freezone` note of its column (`17` / `27`) with `zone: true`, from `timeUs` to `endTimeUs`, and each of its inner notes as a `normal` note with `zoneInner: true`. A zone that DP FLIP moved carries its `sourceChannel` as any moved note does. Every simulation judges the zone as one note of the scratch lane beside the column (`16` / `26`), and gives it the inner notes recorded on that lane within its time, the zone that starts first taking a note two zones cover; `countReplayNotes` and the rulesets' note totals count the zone once and leave the inner notes out. `zone` is rejected on anything but a `freezone` note of `17` / `27` with an end, and `zoneInner` on anything but a `normal` note; a `zoneInner` note no zone covers is judged as a plain note. A `freezone` note without `zone` is not judged, as before. The rule is in [KaleidBeat extensions, FREE ZONE](./research/kaleidbeat-extensions.md#free-zone).

A play of a foot-pedal chart records `FOOTPEDAL` in `chart.laneMode`, and its play fingerprint includes `footPedalChannel` (`17` or `26`), not the path that marked the pedal. When the KaleidBeat 1.0.4 profile assigns 26 to the second scratch, the fingerprint has no pedal. Playback uses the recorded lane mode.

A chart with KaleidBeat `#CONDITIONAL` blocks played with every branch records the blocks in `chart.conditionalBlocks`, with parents before children: `timeUs` (the block's time), `defaultBranch` (the index of its `#DEFAULT` branch, or without one its number of branches) and `branch` (the branch the play took; absent when the play ended before the block was evaluated). A child block whose parent took another branch records the time of that choice and, as `branch`, its number of branches, which stands for an empty one. Each note of a branch carries `conditional: { block, branch }`; a `block` that `chart.conditionalBlocks` does not have is rejected. A long note or FREE ZONE that starts before a block also carries `playedEndTimeUs`, its end as played, when the branch taken moved that end, by its tempo or by an end object of its own; `endTimeUs` then keeps the end in the chart with its `#DEFAULT` branches, which chart verification compares. Every simulation and replay display ends the note at `playedEndTimeUs`. A `playedEndTimeUs` equal to `timeUs` marks a long note whose end the branch took back to its start or before: the play judged it as a tap. A long note judged before the block, let go or held to its end, has no such field: it keeps the end it was judged at. Nor has one that ended before the block, judged or missed. The field is rejected on a note without `endTimeUs` and when it lies before `timeUs`. Chart verification takes one that differs from `endTimeUs` only when a block at or before `endTimeUs` took a branch other than its default. A note outside the blocks that a branch replaces is recorded as a note of the `#DEFAULT` branch, and the note in its place as one of the branch taken. Every simulation judges the untagged notes, a `#DEFAULT` note before its block's time, and from that time on the notes of the branch the block took for the player of the lane (the default when none was recorded); the others are not judged. `countReplayNotes` counts the chart with its `#DEFAULT` branches, and chart verification compares those notes with the play document. The document does not hold the other branches, so a play in which either player took one is left `unchecked` (`conditional`) once the rest matches. `chart.judgeRank.timeline` holds the `#EXRANKxx` changes of the branches the play took (the 1P player's in a two-player play), at their times as played; chart verification compares them up to the first block that took a branch other than its default. `chart.conditionalLamp` is the `LAMP` the conditions read, the clear lamp of the player's best as the play started, by its name in `CLEAR_LAMPS` (`"HARD"`). Re-judging under another ruleset keeps the recorded branches. The rule is in [KaleidBeat extensions, `#CONDITIONAL`](./research/kaleidbeat-extensions.md#conditional).

When the tempo of a branch moves a note of the `#DEFAULT` chart, the note is recorded at both positions, tagged with the first block where the play left `#DEFAULT` and with `clock: true`; the branch that block took decides which one was played. `movedAtUs` on a note is the time of the last block that moved it, so a press before then saw it elsewhere. `movedFrom` lists the places where the note or mine was before a block moved it, or took it away after another block had moved it, the oldest first: `timeUs` is the place, and `untilUs` the time of the block. The list ends with the last place within a second of chart time after its block, since a press before the block reaches no further, and it has only the last of several places in a row beyond that. A note that moved more than once always has the first one, since `movedAtUs` does not tell when it left that. Such a press can have met a mine there, which takes it, have charged an empty POOR to a note, or have waited for one that a block had yet to decide. beatoraja's 9 KEY gives a note one miss at most, and re-judging counts one drawn there against the note at its last place. `absence` on a note says that one block took it away at `fromUs` and a later one brought it back at `untilUs`, as when the first starts a long note over it and the second takes the end of that away. A note that a block had moved also has it when the later block could have brought it back but did not. A press in between found no note there. Two notes with one source lane, one time and one tag are told apart by `alternate` in the tag, a positive integer on all but the first: only several blocks together decide which of them is played, and a lane option can put them on different lanes. Playback matches them by it, in order when a replay does not have it. `decidingBlock` on a note is the index of the last block that had a say in whether the note is in play, where that is not the block of the note's tag: the block's branches can share the note's place or pair the long-note objects of its lane differently. Re-judging lets a press before that block wait for the note; without the field, it takes the block of the tag for the last one. A `down` within a second of chart time before the next block carries `undecided`, which says what the notes of the branches taken no longer show: `waited: true` when the judgment of the press waited for a block, and `noteTimeUs`, the time of the first note ahead on its lane, judged or not, which an empty POOR is measured against. A key bound to several lanes, as a turntable is to the scratch and the FREE ZONE beside it, has `noteTimesUs` in its place, an object of those times by lane that leaves out a lane with no note ahead. Where an earlier press had already judged that first note, `unjudgedTimesUs` has the first one not judged yet, by lane, if it is within a second: LR2 measures its empty POOR against that note. `undecided` is rejected on an `up`, and re-judging ignores it on a chart without blocks.

A branch can bring LR2's negative-BPM reversal, take it away or move it by its tempo. `chart.reversalTimeUs` is the one after the last block; `previousReversal` on a block that changed it is the one until then, with its `timeUs`, or an empty object when the chart had none. Re-judging takes it for an input before the block: a press reaches a mine that only the block puts past the reversal, and a beatoraja LN let go early waits for its tail. Without the field, `chart.reversalTimeUs` applies to every input. Chart verification checks the field against the document as it does `chart.reversalTimeUs`, except on a block nested in a branch taken, where the document has no such path.

In a two-player play, each player takes their own branches: `branch` and `timeUs` are the 1P player's, and `secondPlayer: { branch, timeUs }` holds the 2P player's. Its `branch` is absent when the play ended before the block was evaluated for the 2P player, and its `timeUs` is present only when it differs, as when a child block closed for that player alone. A note belongs to the player of its lane (`1x` / `2x`). Both players share the 1P player's clock, so the 1P player's branch also decides which position of a 2P note tagged `clock: true` was played.

For charts that can reach negative BPM through a branch, the play fingerprint adds `conditionalReversals`. Each path lists branch indices, decision times and the reversal time (or `null`) for replay verification. A closed child block has the time of the choice that closed it. The table covers up to 64 blocks and 256 paths, and up to 100,000 timing entries: the paths times the chart's BPM and STOP objects and measure lengths. It is omitted as a whole beyond any of these, and for a chart with a block that has no `#DEFAULT` branch, with a random draw or with header lines in its control flow; verification then leaves a reversal on another branch unchecked.

A head judged early before a switch loses its tag in the recording and retains its original tail. The replay omits the replacement at the same lane and beat. Shared notes affected by timing changes carry a separate time and tag for each branch. When a choice moves a later decision, the replay records its actual time and pairs shifted shared notes with their default times under the first non-default choice.

When the branches taken moved, replaced or left out a note, `chart.arrangedNotes` also records how the play first laid the notes out, as the difference from `chart.notes`: `removed` lists the notes, by their index, that were not there, and `added` holds those that were there instead. A playback and a retry match a freshly prepared chart with these notes (`resolveReplayArrangedNotes`) to restore its lane arrangement. Re-judging reads from them where a press before a block saw a note, but judges none of `added`. A replay without the field was laid out as `chart.notes` says.

Optional `play.playerChartPlayOptions` names which of those options the player chose rather than the chart's `#OPTION`: `{ judge?, hellJudge?, notes? }`, with `judge` `GOOD2BAD` or `GREAT2BAD`, `hellJudge` `true` and `notes` `DOUBLE`, `COPY` or `DBLCOPY`. Each must equal the value in `chart.chartPlayOptions`. A player's COPY or DBLCOPY there makes the play `no-save` ([play-options.md](./play-options.md), [#1243](https://github.com/nulltask/be-music/issues/1243)).

Hosts pass this program as `PlayerOptions.chartOptionProgram` when replaying. Browser replay supplies an empty program for a replay without this field, so the options of the chart file do not run. Source declarations are not recompiled into an existing effective profile. `play.options`, `play.view` and their changes retain the underlying user speed, while the chart profile reproduces the compulsory display override. This avoids writing authored values into saved user preferences and restores the exact user view when the override clears. Simulations ignore these visual operations; score, input replay, fingerprints and eligibility are unchanged. See [ADR 0026](./adr/0026-chart-authored-display-options.md). NONSTOP records the stitched effective program; a cut-out stage log retains only its ownership window, rebased by its stage offset without applying FIT a second time. It seeds the played start and clears at a finite stage end. The trimmed unplayed prefix has no invented authored state.

Chart-authored HDX LONGMODE is resolved into the recorded chart and note modes, not `chartOptions`. Recorded mode 1 also overrides newly recognized source declarations. A NONSTOP course preserves BMS CN/HCN using internal bmson per-note types. An LN a stage names keeps its mode as well: in those types, or in `prepared.lnMode` of a chart stitched as BMS ([json-spec.md](./json-spec.md#prepared-values)). The replay records the mode each note was played in. See [ADR 0027](./adr/0027-hdx-long-note-modes.md) and [ADR 0063](./adr/0063-long-note-kinds.md#nonstop-courses).

CHART HEADER (AUTO) is recorded as an effective COUPLE/TWO-PLAYER/OFF mode, never as AUTO. A missing recorded mode continues to mean OFF. `simulateReplay` defaults to player 1 for a two-player recording; `player: 2` selects player 2 and its gauge. Two-player recordings are ineligible for single-player online submission (`two-player`); both local results and the shared replay remain available. See [ADR 0028](./adr/0028-player-header-selection.md).

## Blank opening measure

`play.openingMeasureUs` is how long before the chart's second 0 the play started, in chart µs: the blank measure in front of a chart whose first note stands at its very start ([Note at measure 0](./play-options-modifiers.md#note-at-measure-0)). Every time in the replay is the source chart's own, so only what falls in the blank measure has a negative time: key inputs, changes of options, view and tempo, and a mine LR2's ADD MINES put there. The field is absent when the play started with the chart, and a value that is not a positive number is rejected.

Playback and a retry start where the field says, whatever the option says now. Re-judging, chart verification, ghosts and the fingerprints need nothing from it. In a NONSTOP course the replay of the course and of its first stage have the field; the later stages' do not.

## Optional bmson zero-total policy

Per-play `bmsonTotalMode` defaults to `beatoraja`; `spec` suppresses positive recovery only for normalized percentage TOTAL 0. Browser Play options exposes **bmson TOTAL 0** and terminal accepts `--bmson-total-mode spec`. The typed replay field is authoritative; absence means compatibility regardless of the viewer. Affected manual plays and courses remain stored and simulated with `unranked: 'bmson-total'`, without ordinary best-record or ranking updates. Positive-total opt-ins remain comparable. Damage, initial HP, carry and chart fingerprints stay unchanged. See [ADR 0030](./adr/0030-bmson-zero-total.md).
