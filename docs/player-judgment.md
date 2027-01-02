[Japanese version](./player-judgment.ja.md)

# Player judgment, scoring, and gauges

[Shared player specification](./player-spec.md)

<details>
<summary>Table of contents</summary>

- [Compat rulesets](#compat-rulesets)
- [Judgment width](#judgment-width)
  - [Window shape](#window-shape)
  - [Baseline widths](#baseline-widths)
  - [That-Which-Must-Not-Be-Named windows and their evidence](#that-which-must-not-be-named-windows-and-their-evidence)
  - [BMS initial judgment width](#bms-initial-judgment-width)
  - [BMS conversion formula](#bms-conversion-formula)
  - [BMS dynamic judgment width change](#bms-dynamic-judgment-width-change)
  - [bmson initial judgment width](#bmson-initial-judgment-width)
  - [Override for debugging](#override-for-debugging)
  - [Display treatment](#display-treatment)
- [Judgment words and side effects](#judgment-words-and-side-effects)
  - [`PERFECT` / `GREAT` / `GOOD`](#perfect--great--good)
  - [`BAD`](#bad)
  - [`POOR`](#poor)
  - [Blank keystroke (no candidate) — LR2-compatible empty POOR](#blank-keystroke-no-candidate--lr2-compatible-empty-poor)
  - [Landmine](#landmine)
- [NOTES・combo・score](#notescomboscore)
  - [`summary.total`](#summarytotal)
  - [combo](#combo)
  - [EX-SCORE](#ex-score)
  - [SCORE](#score)
  - [Empty POOR](#empty-poor)
- [Groove Gauge](#groove-gauge)
  - [Basic policy](#basic-policy)
  - [Initial and default values (`lr2`)](#initial-and-default-values-lr2)
  - [Increase/Decrease](#increasedecrease)
- [Long Note](#long-note)
  - [How to count NOTES](#how-to-count-notes)
  - [Long-note kinds](#long-note-kinds)
  - [Manual Play](#manual-play)
  - [Auto Play](#auto-play)
  - [AUTO SCRATCH](#auto-scratch)

</details>

## Compat rulesets

Every play uses the compat ruleset selected through `PlayerOptions.judgeRuleset`. The available values are `lr2` (the default), `beatoraja`, `dx`, or `plugout`. The ruleset determines judgment windows, which note a press judges, long-note behavior, empty POOR, gauge types and curves, and scoring. [`packages/player-engine/src/ruleset/definitions.ts`](../packages/player-engine/src/ruleset/definitions.ts) · [`docs/replay.md`](./replay.md)

A live play and the re-judging of its replay run the same judge core on the same tables ([ADR 0078](./adr/0078-one-judge-for-plays-and-replays.md)). An equivalence test suite checks that each judgment matches for the same recorded input stream.

`plugout` follows plugout4 -ARCADE EDITION-, the player of LRX charts: fixed windows by rank, charge long notes whose
end is a release, NORMAL / EASY / HARD / HAZARD gauges with EX variants, a score out of 100,000 and lamps up to
PERFECT. Its rules and their sources are in [ADR 0044](./adr/0044-plugout-ruleset.md).

The rest of this chapter describes the **`lr2` ruleset**, which is the default.

## Judgment width

### Window shape

A window is a signed `[late bound, early bound]` pair in microseconds, resolved per lane kind (key vs scratch) and
per context (note vs long-note end). LR2 uses one table for all four contexts; beatoraja widens scratch by 10 ms
per judge and gives long-note ends their own table.

LR2 compares times in whole milliseconds. Be-Music compares them in microseconds under every ruleset, LR2's included: a
replay records microseconds, lr2oraja judges LR2's windows in microseconds too, and the two never differ by more than
1 ms. The note's time and the input's are each rounded to a microsecond before they are compared, so an input on the very
edge of a window gets the same judgment in the play and from its replay.

### Baseline widths

The player bases its windows on LR2's measured judgment widths (hitkey's diary entry of 2015-01-19; they match lr2oraja's LR2-compatible table).

| `#RANK`         | `PGREAT`                                            | `GREAT` | `GOOD`   | `BAD`    |
| --------------- | --------------------------------------------------- | ------- | -------- | -------- |
| `0` `VERY HARD` | `±8ms`                                              | `±24ms` | `±40ms`  | `±200ms` |
| `1` `HARD`      | `±15ms`                                             | `±30ms` | `±60ms`  | `±200ms` |
| `2` `NORMAL`    | `±18ms`                                             | `±40ms` | `±100ms` | `±200ms` |
| `3` `EASY`      | `±21ms`                                             | `±60ms` | `±120ms` | `±200ms` |
| `4` `VERY EASY` | Same as `NORMAL` (LR2 treats `#RANK 4` as `NORMAL`) |         |          |          |

The `BAD` width is fixed at `±200ms` regardless of rank or extension commands. Scratch uses the same widths as the keys.
The boundaries of `PERFECT` / `GREAT` / `GOOD` / `BAD` are determined by these four windows, walked inner to outer.
An input outside every window reaches no note: the lane keysound plays and the press falls through to the
empty-POOR path. `POOR` is a note that was missed outright.

### That-Which-Must-Not-Be-Named windows and their evidence

The `dx` ruleset, DX Mode, follows That-Which-Must-Not-Be-Named. It rests on community measurement [C] for its ordinary notes only, and keeps every other bound visibly provisional ([#1189](https://github.com/nulltask/be-music/issues/1189)).

| Context                    | Window                                                                             | Evidence                                                                                                                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes and scratch          | PG ±16.67 / GR ±33.33 / GD ±116.67 / BD ±250 ms (±1 / 2 / 7 / 15 frames at 60 fps) | [C] ([iidx.org](https://iidx.org/compendium/gauges_and_timing))                                                                                                                                                                     |
| Empty POOR                 | late 150 / early 500 ms                                                            | Provisional: iidx.org lists it as "?" and says the numbers "are not precisely known"; beatoraja's SEVENKEYS miss window (`JudgeProperty` [V]) is borrowed                                                                           |
| CN release                 | only PGREAT inside ±200 ms; BAD to +220 / -280 ms                                  | The rule is [C]: the release judgment "only has PGREAT; GREAT and GOODs get automatically upgraded to PGREAT". The bounds are provisional: beatoraja's SEVENKEYS long-note end GOOD and BAD windows (`JudgeProperty` [V]), unscaled |
| CN after a BAD / POOR head | no tail judgment                                                                   | [C] (same page)                                                                                                                                                                                                                     |

iidx.org's "±120, ±160, ±200, {+220, -280}" release windows describe beatoraja, not this game. A play judged under `dx` stores these bounds in its result like any other; results that depend on an empty POOR or a CN release near a bound are only as exact as the borrowed values.

### BMS initial judgment width

BMS determines the judgment range at the start of playback using the following priority order.

1. `#DEFEXRANK`
2. `metadata.rank`: `#RANK` (`index`), or a value in `percent` on the `#DEFEXRANK` axis
3. Default value `#RANK 2`

`#DEFEXRANK` is treated as a percentage value.
`100` is the standard value and has the same width as `NORMAL`.
The player interprets `#DEFEXRANK` with `Number.parseFloat()` and only accepts values ​​​​that are finite and greater than `0`.

`#RANK` maps onto the internal judgerank percent axis `[25, 50, 75, 100, 75]` (`VERY HARD` = 25 / `HARD` = 50 / `NORMAL` = 75 / `EASY` = 100 / `VERY EASY` treated as `NORMAL`).
A `#RANK` is interpreted by rounding down to an integer, and values ​​​​outside the range are invalidated and fallback to the default value.

### BMS conversion formula

`#RANK` reads the measured table above directly.

`#DEFEXRANK n` scales the `#RANK 2` widths by `n / 100` ([#1190](https://github.com/nulltask/be-music/issues/1190)). For example `#DEFEXRANK 120` yields `PGREAT=21.6ms`, `GREAT=48ms`, `GOOD=120ms`, `BAD=200ms` (fixed), and `#DEFEXRANK 50` yields `9ms` / `20ms` / `50ms`.
Only `PGREAT` / `GREAT` / `GOOD` scale, and no width ever exceeds the fixed `BAD` gate of `±200ms`.

LR2 has no `#DEFEXRANK`, so this is a Be-Music extension of the `lr2` ruleset. nanasigroove defines the value as a percentage where `100` is `#RANK 2` [C], and the extension takes that definition as it is: the `#RANK 2` width is the base value. It does not place the value among LR2's other ranks, so `#DEFEXRANK 133` is not `#RANK 3`.

A fractional judgerank that is not a `#DEFEXRANK` (bmson `judge_rank` and PRACTICE's JUDGERANK) is still interpolated piecewise-linearly over the judgerank percent anchors (25 / 50 / 75 / 100) of the measured table — the same model as lr2oraja's `JudgeWindowRule.LR2` — with values beyond `EASY` extrapolated along the final segment.

### BMS dynamic judgment width change

In BMS, you can use the `#xxxA0` channel and `#EXRANKxx` to change the judgment range during the performance.
The player resolves the event value of the `A0` channel as a key in `#EXRANKxx`, reads the value with `Number.parseFloat()`, and uses it only if it is finite and greater than `0`.
The adopted value shares `#DEFEXRANK`'s unit and its scaling — a percentage of the `#RANK 2` widths — so `#EXRANKxx 100` restores exactly the `NORMAL` judgment width and `#EXRANKxx 50` halves it.

If `#EXRANKxx` is undefined, an empty string, a non-number, or less than or equal to `0`, the event does not change the judgment width.
If there are multiple `A0` events, they are applied in chronological order, and the value reached later becomes the subsequent judgment width.

In the current implementation, this dynamic change is applied on the manual judgment side of `manualPlay()` and `AUTO SCRATCH`.
Normal `AUTO` treats all notes as `PERFECT`, so the judgment width derived from chart rank does not affect the score result.

A `#EXRANKxx` change applies under `lr2` only. It moves `PGREAT` / `GREAT` / `GOOD`, for note heads and long-note ends alike. `BAD` stays at `±200ms`, so the search for a candidate note, the detection of a missed note and the expiry of an invisible note do not move.

Each judgment reads the width in force at its own instant, as LR2 reads its one global `judgetime[]`: a press (the
candidate search, its classification, the multi-BAD collector, a mine's press leg, a press on a held long note) uses the
width at the press, and a release (an LN's early release, a charge note's tail) the width at the release. A note's miss
deadline and a charge tail's late window use the width at the note and at the tail, and a mine's entry and settling
the width at the mine. The engine and the replay simulator read the same instants.

### bmson initial judgment width

bmson determines the judgment width using the following priority order.

1. `metadata.rank` in `percent` (`info.judge_rank`)
2. Default value `100`

bmson's `judge_rank` shares the `100 = NORMAL` percentage unit with `#DEFEXRANK`, but converts through the LR2 anchor interpolation instead of scaling the `#RANK 2` widths. The two agree at `100` and differ away from it: a `judge_rank` of `120` is `±19.8/±52/±112ms`, where `#DEFEXRANK 120` is `±21.6/±48/±120ms`.
Therefore `judge_rank: 100` is exactly `NORMAL` (`±18/±40/±100/±200ms`).
The `beatoraja` ruleset uses `judge_rank` as the judgerank directly, and a bmson chart without it judges like
`judge_rank: 100` (the bmson default; PGREAT `±20ms` in 7 KEY), never like BMS `#RANK 2`.

In the current implementation, bmson does not have dynamic judgment width change equivalent to BMS's `#EXRANKxx`.

### Override for debugging

The `judgeWindowMs` option overrides the `BAD` width under `lr2` and `plugout`; `beatoraja` and `dx` ignore it.
`PGREAT` / `GREAT` / `GOOD` keep the scaling result derived from rank, but under `lr2` none exceeds the override: `50` also makes `GOOD` ±50 ms.

This override applies not only to the initial judgment width but also after dynamic changes by `#EXRANKxx` in BMS.
This means that even if `#EXRANKxx` changes, the `BAD` width with debug overrides will always be that fixed value.

### Display treatment

The rank display resolved from the current chart is displayed on the song selection list, TUI, and result screen.
BMS with `#DEFEXRANK` will display that number, and normal `#RANK 0-4` will display the corresponding label.
Similarly, `PLAYLEVEL` uses the display value resolved from the chart, and if `#PLAYLEVEL` is omitted in BMS, it will give a BM98-compatible default value of `3`.
The terminal player shows `?` for a `PLAYLEVEL` of `0` and rounds decimals to two places; the browser's built-in skins show the value as it is. A string `PLAYLEVEL` is displayed as is.
`DIFFICULTY` only displays integers between `1-5`. In the song selection list, arrange them in the order of `PLAYER -> DIFFICULTY -> PLAYLEVEL -> filename`, use the keys `1-5` to switch the `DIFFICULTY` filter, and press `0` to cancel it. A chart whose `DIFFICULTY` is unspecified or out of range gets one estimated from its names instead (a difficulty word in the subtitle or a bracketed part of the title, such as `[SP ANOTHER]`, else a word or an abbreviation in the file name, such as `_hyper` or `7a`), as beatoraja fills one in for its song database. When the names suggest none, the note count gives one by beatoraja's bounds (under 250 notes BEGINNER, 600 NORMAL, 1000 HYPER, 2000 ANOTHER, else INSANE). An estimated value is sorted and filtered like a declared one and shown with a mark: `?` from the names (`3?`, `HYPER?`), `??` from the note count (`3??`, `HYPER??`), which is right far less often (about 60% against charts that name their difficulty, against 97% for the names). A chart with neither, or without notes, is not filtered and is displayed as `-`. Replays, scores and written charts keep only the chart's own `#DIFFICULTY`.

A BMS that has dynamic changes using `#EXRANKxx` will have a displayed rank of `RANDOM`.
This is because the judgment range changes midway through the score, and it cannot be expressed with a single fixed label.

However, there is still no ability to dynamically update the TUI's `BAD` width display after play has started.
The `Judgment window (<ruleset id>): ...` line that appears on the current TUI/standard output only displays the width at the start of playback.

## Judgment words and side effects

### `PERFECT` / `GREAT` / `GOOD`

These are success tests.
When the judgment is confirmed, do the following:

- Increment the corresponding `summary` counter.
- Add EX-SCORE.
- Increase combo by 1.
- Update score.
- Add groove gauge.

`FAST` / `SLOW` records only `GREAT` and `GOOD`.
`PERFECT` does not increase FAST/SLOW.

### `BAD`

`BAD` is a failure judgment.
When the judgment is confirmed, do the following:

- Add `summary.bad`.
- Set combo back to 0.
- Update score.
- For ordinary note `BAD`, apply the gauge's `BAD` change (`-4` on `GROOVE`).
- Show the [POOR image](#poor-image).

### `POOR`

`POOR` is a failure for the note being played.
Occurs when a note passes the `BAD` window without being hit.

When `POOR` occurs, do the following:

- Add `summary.poor`.
- Set combo back to 0.
- Apply the gauge's `POOR` change (`-6` on `GROOVE`).
- Show the [POOR image](#poor-image).
- Update judge/combo display to `POOR`.

### POOR image

A BAD, a POOR and an empty POOR show the POOR image (the chart's channel `06`). The judge core alone decides it (`showPoorBGA`) and tells every host with `trigger-poor-bga`, which also starts bmson `miss` events and `#TEXT00`; a host only times the image.

- It shows for 500 ms from the judgment, the shipped default of LR2 (`<poorbga>500</poorbga>` in its `config.xml`) and of beatoraja (`misslayerDuration`). Another one starts the time again. A hit does not end it, as in both references; a seek does (`clear-poor-bga`).
- LR2 shows it on every one of the three (OpenLR2 `ApplyJudgeNote`, `LR2f.cpp:1937-1943`), and `dx` and `plugout` follow it. beatoraja shows it after a judgment that leaves the combo at 0 (`BMSPlayer.update`), so under `beatoraja` an empty POOR that keeps a running combo shows none (`poorBGAOnlyWithoutCombo`). Its five-key and PMS rules cut the combo, so there every empty POOR shows it.
- A mine shows none, in either.
- On a beatoraja skin the layer draws over the base outside that time, as `BGAProcessor` does.

### Blank keystroke (no candidate) — LR2-compatible empty POOR

If there is an input but no undecided notes inside the `BAD` window for that lane set, fire an LR2-compatible "empty POOR" (空POOR).

A press goes through these steps in the judge core (`judge-core-press.ts`); the rules for each step follow.

```mermaid
flowchart TD
  press(["press on lanes"]) --> held{"lane holds a<br/>long note?"}
  held -->|"yes, for that lane"| ln["re-press or<br/>pressDuringLongNote"]
  held -->|no| mines{"LR2's mine rule, and a mine<br/>is the lane's next object?"}
  mines -->|yes| mine(["the mine alone takes<br/>the press"])
  mines -->|no| scan{"unjudged note whose own<br/>windows take the press?"}
  scan -->|"yes: best by<br/>ruleset selection"| judge["judge the note<br/>(+ multi-BAD)"]
  scan -->|no| miss{"note within the<br/>ruleset miss window?"}
  miss -->|yes| empty["empty POOR, with<br/>that note's keysound"]
  miss -->|no| harmless(["the lane's own<br/>keysound only"])
```

- The mines come first under `lr2`, `dx` and `plugout`: see [Landmines](./player-spec.md#landmines).
- The trigger condition is that a note on the same lane falls inside the **ruleset's miss window**. LR2's reaches less than 1 s ahead of the note and never behind it (OpenLR2 `ProcSinglenote`, `LR2f.cpp:7524`; fixed, independent of rank / EXRANK), so under `lr2` an empty POOR never fires after a note passes and a press with no note within the next second is harmless: only the keysound plays. beatoraja's window reaches 500 ms early and 150 ms late (175 ms on 9 KEY).
- Under `lr2` and `plugout` an empty POOR is about the lane's **next unjudged note** alone (`emptyPoorOnNextNoteOnly`). A note already judged draws none, so a lane whose last note is judged can be pressed freely. `beatoraja` and `dx` take the note nearest to the press, judged or not (beatoraja's `MissCondition.ALWAYS`).
- It fires **repeatedly** for the same note while mashing in front of it, except on 9 KEY under `beatoraja`.

A press can judge more than one note (**multi-BAD**, `multiBad`). Under `lr2`, a press that judges a tap BAD goes on to the lane's next object inside the BAD window, until it meets one that it does not judge BAD (OpenLR2 `ProcSinglenote`, `LR2f.cpp:7518-7521`):

- An LN there is judged once, by its start point, and leaves the lane as a tap does.
- A CN or HCN, which LR2 does not have, ends the chain untouched.
- A mine ends the chain, and goes off if it is less than the early GREAT bound ahead.

`plugout` passes the press on only to a note less than 3 ms after it.

On 9 KEY, `beatoraja` charges a note **one miss at most** (`oneMissPerNote`, from beatoraja's `JudgeProperty.PMS`: `MissCondition.ONE`, and no BAD in `judgeVanish`):

- A BAD costs gauge and breaks the combo as elsewhere, but leaves its note on the lane, and starts no hold on a long note. An empty POOR is charged to the nearest unjudged note that has drawn no miss.
- From then on only a press within GOOD takes the note. A press farther from it passes on to the next note in reach.
- If no press takes it, the note goes by without a POOR. The tail of a CN or HCN is still missed, once.
- A BAD judges its note all the same, so a `#DEFAULT` note that drew one before its `#CONDITIONAL` block stays on the lane when the block takes another branch. A note that drew an empty POOR leaves with its branch.
- `summary.judgedNotes` counts the notes judged, since the judgments no longer tell: a note hit after its BAD has two, and one that goes by after an empty POOR has none.
- A play is a FULL COMBO when the running combo covers every note, so an early BAD on the first note does not prevent it.

Empty POOR mirrors LR2's phantom-press behaviour:

- Increment `summary.emptyPoor`, and do NOT touch the note-judgment counters (`perfect` / `great` / `good` / `bad` / `poor`) — no note was consumed. Whether a player's POOR counter displays the two summed is a presentation choice; LR2's does (OpenLR2 `ApplyJudgeNote` increments `playerstat.poor` for the empty-POOR branch).
- Do NOT change EX-SCORE or the score.
- Cut the combo only where the ruleset says to (`comboBreaksOnEmptyPoor`): beatoraja's five-key and PMS rules do; LR2, DX Mode and plugout do not.
- Apply `EMPTY_POOR` to the gauge — the delta lives in the ruleset's gauge table ([`gauge-tables.ts`](../packages/player-engine/src/ruleset/gauge-tables.ts)). Under `lr2`: GROOVE `-2`, HARD `-2` (subject to the TOTAL multiplier), EASY `-1.6`, DEATH `0`. Nearly harmless on GROOVE / EASY; a drain on HARD.
- Show the [POOR image](#poor-image), under `beatoraja` only when no combo is running.
- Show `POOR` on the judge display of the lane pressed, for as long as the skin shows any judgment (1 s in the terminal) (`publishJudgeCombo`, with the lane as `channel`, `poor: 'empty'` and, as `emptyPoorDeltaMs`, how late the press is for the nearest note in reach, negative when early; it counts as neither FAST nor SLOW), so a press on a 2P lane shows on the 2P side, in a two-player play and in a one-player double play alike. LR2 and beatoraja agree: LR2 applies the empty POOR with its lane and takes the side from it (OpenLR2 `LR2f.cpp:7525`, `7585`, `ApplyJudgeNote`), and beatoraja passes it to `updateMicro` with the lane, which picks the judge region (`JudgeManager.java:440`, `452`, `458`, `677-692`). When a press reaches several lanes, it is the first with a note in reach. On a beatoraja skin the cue shows the [MISS image](./beatoraja-skin.md#judgment-image-on-the-judge-plate), ends no long note held on the lane and gives the lane the [judgment value](./beatoraja-skin.md#lane-judgment-values) 10 or 11, which puts a key beam of two images back to its first one. The LR2 spec separates op 246 (1P empty POOR) / 266 (2P empty POOR) from op 245 / 265 (missed POOR), but both NOWJUDGE indices currently resolve to the same `'poor'` skin slot in this implementation, so the rendered sprite is identical.

A press that judges no note still sounds, as in LR2 and beatoraja:

- An empty POOR plays the keysound of the note it is about.
- Any other press plays the lane's own keysound: that of the last note the lane has got to. The lane gets to a visible note when the note is judged, or else at the note's time, and to an invisible note at its time. Before that it is the lane's first visible note.
- While a mine is the lane's next object under LR2's mine rule, a press plays nothing.

`plugout` moves the lane's sound by a rule of its own ([`plugout-lane-sound.ts`](../packages/player-engine/src/core/plugout-lane-sound.ts)).

Without key-state input (a terminal that sends no release events, so key repeat re-sends the key that played a long note), a note-less press on a lane before the tail of a long note it played is taken as a key repeat: it judges nothing and fires no empty POOR. With key-state input (kitty keyboard protocol, browsers, replays) there is no such window: every press is a real press and is judged as LR2 and beatoraja judge it.

### Landmine

A mine does not emit a judgment cue or change combo/EX-SCORE. LR2beta3 increments POOR and `minePoor` once, with only the mine's raw damage. DX Mode and `plugout` take that policy; `beatoraja` keeps gauge-only accounting.
It only applies the mine damage to the gauge and triggers `#WAV00` when defined. See [Landmines](./player-spec.md#landmines) for the detonation conditions and the damage rule.
An object value that is not a two-character upper-case base36 ID (or is `00`) falls back to the default damage of `4%`; under `#BASE 62` this also covers lower-case values. A bmson mine without `damage` deals zero damage.

The basis for this rule is documented in [`bms-spec.md`](./bms-spec.md).

## NOTES・combo・score

### `summary.total`

`summary.total` is the active ruleset's **judgment count** — its EX-SCORE denominator, not the number of notes on
screen. Charge-note styles count a long note's head and tail separately, so one long note contributes two.

It does not contain the following elements:

- FREE ZONE
- Landmine
- invisible note
- Terminal object of `#LNOBJ`

### combo

combo is increased only by `PERFECT` / `GREAT` / `GOOD`.
`BAD` and `POOR` return combo to 0.

### EX-SCORE

EX-SCORE is That-Which-Must-Not-Be-Named compatible.

- `PERFECT`: `+2`
- `GREAT`: `+1`
- Otherwise: `+0`

### SCORE

`score` is whatever the active ruleset defines.

- `lr2` reports LR2's money score, `floor((4 × PGREAT + 2 × GREAT + GOOD) × 50000 / notes)`, capped at `200000`.
  It is purely a function of the judge tally — there is no combo term.
- `beatoraja` and `dx` report EX-SCORE, which is what they display. That-Which-Must-Not-Be-Named retired its own money score in
  BISTROVER.
- `plugout` reports plugout's own score, `100000 × PGREAT / notes + 50000 × GREAT / notes + 25000 × GOOD / notes`, each
  term truncated to an integer, `100000` at most.

Hosts import score types and helpers from `@be-music/player-engine/ruleset`: `ScoreSummary`, `JudgmentKind`,
`createEmptyScore`, `computeScoreRate`, the DJ Ranks (`resolveDXRankIndexFromScore`, `resolveDXRankLabel`,
`DX_RANK_LABELS`), `resolveLR2MoneyScore`, `resolveDisplayedPoor` and `poorCountsEmptyPoors`.

### Empty POOR

An empty POOR (空POOR) is a press with no note in reach but one inside the ruleset's miss window. It costs gauge
and fires the POOR cue without consuming a note, so it never reaches EX-SCORE and is counted in
`summary.emptyPoor` rather than `summary.poor`. LR2's miss window is early-only (`{0, 1 s}`) — a press up to a
second before a note charges one, a press after never does; beatoraja's reaches 500 ms early and 150 ms late (175 ms on 9 KEY).
Whether it breaks the combo is the ruleset's call: beatoraja's five-key and PMS rules say yes; LR2, DX Mode and plugout say no.

Whether a player's POOR counter displays `poor` and `emptyPoor` summed is a presentation choice that
`poorCountsEmptyPoors` makes by the ruleset. LR2's counter does sum them (OpenLR2 `ApplyJudgeNote` increments
`playerstat.poor` for the empty-POOR branch, and LR2 exposes no separate stat), so under `lr2` every readout shows
the sum: a play's POOR row and per-judge rates, the results of a play and of a course run, and the terminal player. A result keeps the engine's count beside it as `judgedPoor`. beatoraja shows an empty-POOR
figure of its own, That-Which-Must-Not-Be-Named's counter is unmeasured, and `plugout` does not sum them either, so these three keep them apart. `PlayerSummary` always reports the
split.

## Groove Gauge

### Basic policy

- The gauge is picked with `PlayerOptions.gauge`, spelled in LR2's names (`GROOVE` / `EASY` / `HARD` / `DEATH` / `P-ATTACK` / `G-ATTACK`),
  and each ruleset maps that pick onto its own line-up: `GROOVE` is beatoraja's `NORMAL`, `DEATH` its `HAZARD`,
  and DX Mode refuses a bare `DEATH` outside a course. Its course gauges use `EXHARDCLASS` for `DEATH`.
- The ruleset owns the curve: per-judge deltas, TOTAL scaling, guts softening, the death border, and the clear
  rule (a threshold for the recovery gauges, "never bottomed out" for the survival gauges).
- The selected gauge governs the run. It is not a colour: HARD really drains, and a HARD run that bottoms out
  reports `failedMidPlay` and can no longer clear.
- A survival gauge that empties ends the play there, as in LR2 and beatoraja (`PlayerOptions.endOnFailure`, default
  `true`): the judgment that emptied it is the last one counted, and the play stops. With `endOnFailure: false` the run
  keeps judging to the end of the chart on a dead gauge. The replay records the flag, so re-simulations stop at the
  same judgment; logs from before it existed keep judging to the end. A gauge auto-shift policy other than NONE plays
  on, and so does a single chart on plugout's gauges, whose emptied gauge stays at 0 (`resolveGaugeEndOnFailure`).
- A course stage (`PlayerOptions.course`) runs on the ruleset's course gauge instead, starting from the value the
  previous stage left. See [Courses and dan certification](./course.md#playing-a-course-stage). Under `lr2` a
  GROOVE or EASY pick still holds mine damage at `2%` on the course gauge, as LR2 does for those picks in a course
  (OpenLR2 `LR2f.cpp` L2054-L2056); a judgment below `2%` still fails the stage.
- Under `lr2` TOTAL is an integer, as LR2 keeps it: `#TOTAL` and the default TOTAL are truncated, and a value below
  `1` takes the default (OpenLR2 `LR2f.cpp` L26299, L27566-L27579).
- The tables live in [`packages/player-engine/src/ruleset/gauge-tables.ts`](../packages/player-engine/src/ruleset/gauge-tables.ts)
  and are applied through `RulesetGauge`. The shared engine is the authority for final score and summary values;
  browser scenes mirror `summary.gauge`.

### Initial and default values (`lr2`)

- `GROOVE` starts at `20%`, floors at `2%`, and clears at `80%`
- `EASY` starts at `20%`, floors at `2%`, and clears at `80%` with gentler numbers
- `HARD` / `DEATH` start at `100%` and fail the moment they drop below `2%`. LR2 has no `EX-HARD`; its `P-ATTACK` and
  `G-ATTACK` are offered too ([Play options](./play-options.md))
- Upper limit is `100%`
- When `#TOTAL` is specified (and above 0), use that value as is
- When `#TOTAL` is absent or ≤ 0, LR2's note-count formula supplies it (`LR2_bmsload.cpp`): `(n / 5 + 200) × 0.8` below
  400 notes, `((n - 400) / 2.5 + 280) × 0.8` below 600, `((n - 600) / 5 + 360) × 0.8` above. beatoraja uses its own
  default (`max(260, 7.605 n / (0.01 n + 6.5))`, or `max(300, 7.605 (n + 100) / (0.01 n + 6.5))` in the 24 / 48 KEY and
  generic keyboard modes), and plugout LR2's curve without the `× 0.8`, truncated to an integer; the DX Mode gauge does not read TOTAL at all (its recovery comes from
  the note count), and the TOTAL it reports follows the LR2 curve.
- By default, bmson `info.total` is not an absolute TOTAL but a percentage of the ruleset's default: every ruleset plays it as
  `total / 100 ×` its own default, and a value ≤ 0 means 100 % (beatoraja `BMSPlayerRule.validate`). A bmson chart
  without `total` therefore plays at the ruleset default, not at TOTAL 100.
- `summary.gauge.effectiveTotal` reports the resolved value, and beatoraja skins' TOTAL readout (ref 368) shows it during
  play and on the result screen. Replays record the chart's raw value and resolve it again on replay.

### Increase/Decrease

`noteCount` is the number of notes played for TOTAL / EX-SCORE / SCORE.
FREE ZONE, mines, and invisible objects are not included in `noteCount`.

The following deltas describe the `lr2` ruleset's `GROOVE` gauge. `HARD`, `DEATH`, `EASY`, and the other rulesets' values live in [`gauge-tables.ts`](../packages/player-engine/src/ruleset/gauge-tables.ts).

`baseGain = effectiveTotal / noteCount`

- `PGREAT`: `+baseGain`
- `GREAT`: `+baseGain`
- `GOOD`: `+baseGain / 2`
- `BAD`: `-4`
- `POOR`: `-6`
- Landmine explosion: `-mineValue(base36)` (or the bmson `damage`, zero when a bmson mine has none), applied as a raw delta

The value after gauge update is clamped to the current gauge type's min/max range.

Each source's gauge keeps its own precision ([#1090](https://github.com/nulltask/be-music/issues/1090)). beatoraja's gauges, its class gauges included, run in Java `float`: the table, its TOTAL, LIMIT_INCREMENT and MODIFY_DAMAGE scaling, each delta and each sum round to single precision, under whichever judge ruleset plays them. LR2 keeps HP and its deltas in `double`, but divides the per-note GROOVE and EASY gain in single precision (`total / (float)notes`, then × 1.2 for EASY) [R]. AC's gauges stay in double precision. The live play and the replay simulator share the gauge, so a replay re-judges to the same value, and the rulesets' development revision `/0` takes the change without a bump ([ADR 0019](./adr/0019-source-qualified-option-values.md)). [beatoraja GrooveGauge](https://github.com/exch-bms2/beatoraja/blob/8320241d8481e0826c703878c3eba01cd81ca3e4/src/bms/player/beatoraja/play/GrooveGauge.java#L176-L240) · [OpenLR2 gain calculation](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27658-L27660)

The `HARD` / `EASY` variants follow the LR2 values (beatoraja `GaugeProperty`'s `HARD_LR2` / `EASY_LR2`). `DEATH` follows LR2 itself (OpenLR2 `LR2f.cpp` L27673-L27680), not beatoraja's `HAZARD_LR2`.

- `HARD`: recovery `PGREAT/GREAT +0.1` / `GOOD +0.05` (TOTAL-independent); damage `BAD -6` / `missed POOR -10` / `empty POOR -2`. Damage is multiplied by lr2oraja's `MODIFY_DAMAGE`, the larger of a `#TOTAL` factor (`×1.0` at `TOTAL ≥ 240` up to `×10` below `112`) and a note-count factor (`×10` at 20 notes or fewer down to `×1.0` from 1000 notes), and softened by `×0.6` while the gauge is under `32%` (lr2oraja rounds the gauge down to an even percent before
  the comparison, so "display 30 %" is internal 32 %).
- `EASY`: gains are `1.2×` GROOVE, damage is `0.8×` GROOVE (`BAD -3.2` / `POOR -4.8` / `empty POOR -1.6`). The clear threshold stays at `80%`, same as GROOVE.
- `DEATH`: no recovery (`PGREAT` / `GREAT` / `GOOD` `0`); `BAD` / missed `POOR` are `-100` (instant death); an `empty POOR` costs nothing (`0`). beatoraja's `HAZARD` keeps its own `+0.15` / `+0.06` recovery and `empty POOR -10`.
- `DEATH` (LR2's HAZARD) also needs `80%` or more at the end of a single chart to clear, as LR2's CheckClear checks it like GROOVE ([L1842-L1862](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L1842-L1862)): a mine can leave a surviving run FAILED, and a clear earns NORMAL. `DEATH-CORRECTED` (**DEATH corrected** in the Options dialog) is the same gauge without that border: it clears by surviving. Under beatoraja rules it reads as beatoraja's `DEATH`, DX Mode refuses both outside a course, and a course plays both on the same course gauge ([#1082](https://github.com/nulltask/be-music/issues/1082)).
- `HARD` / `DEATH` collapse to `0%` (FAILED, no recovery) the moment they drop below `2%`. Raw deltas such as mine damage bypass the guts softening and the TOTAL multiplier.

## Long Note

### How to count NOTES

A long note's kind decides how many judgments it is worth, under every ruleset: an LN and an HLN one, a CN and an HCN
two (head and tail). The note count, TOTAL's default and the EX-SCORE total follow the kinds the play uses, after the
[Long Note Override](./play-options-modifiers.md#long-note-override).

The terminal object of `#LNOBJ` itself is never counted.
Long notes derived from `#mmm51-69` are counted the same way as `#LNOBJ` ones.

### Long-note kinds

The chart says which kind each long note is, and no ruleset changes it ([ADR 0063](./adr/0063-long-note-kinds.md)):

| Mode | Kind | Judgments | Tail judged | Gauge ticks while it passes |
| ---- | ---- | --------- | ----------- | --------------------------- |
| `1`  | LN   | 1         | No          | No                          |
| `2`  | CN   | 2         | Yes         | No                          |
| `3`  | HCN  | 2         | Yes         | Yes                         |
| `4`  | HLN  | 1         | No          | Yes                         |

- In BMS the end object decides first (`#CNOBJ`, `#HCNOBJ`, `#HLNOBJ`), then `#LNMODE`. In bmson the per-note `t` takes precedence over `info.ln_type`.
- A chart that names no kind takes the player's [LN MODE](./play-options-modifiers.md#ln-mode), and LN, the format's default, without one.
- The Long Note Override may then play every judged long note as one kind, whichever ruleset judges.

Each ruleset judges the kinds its source does not have with values supplied for them:

- `lr2` judges a CN's or HCN's head and tail each on LR2's windows, the head with a late `BAD`, and gives an HCN and an
  HLN the shared tick (below). A charge note on a scratch lane is a back-spin scratch, as under `beatoraja`.
- `beatoraja` plays an HLN as one judgment with the HCN's ticks.
- `dx` and `plugout` settle an LN once, as `beatoraja` does, with the worse of the head and the release. A `BAD` or
  `POOR` on a charge note's head cancels its tail judgment, as before.

FREE ZONE is not a long note and `#LNMODE` does not apply to it: it is drawn and never judged ([FREE ZONE](./player-spec.md#free-zone)).

### Manual Play

In manual performance, the start point side judgment is calculated when inputting the long note start point.
However, the final decision timing depends on the note's mode, after the play options.

- Mode `1` (LN): the head judgment is held and confirmed once, at the end point. Releasing before the end point
  stops the lane sound and is judged by the ruleset (`lnEarlyRelease`): `lr2` makes a release more than
  the `GOOD` window before the tail a `BAD` and otherwise keeps the head judgment (OpenLR2 `ProcLongnote`);
  `beatoraja` takes the worse of the head and the release judged against the long-note-end windows, and makes it a
  `BAD` when that is `BAD` or worse. The release settles the LN at once, except under `beatoraja`, which follows
  beatoraja 0.9.0 ([`JudgeManager`](https://github.com/exch-bms2/beatoraja/blob/8223d81755b929438257edcc008d662747d85fbe/src/bms/player/beatoraja/play/JudgeManager.java)):
  a release judged `GOOD` or better counts only once the tail passes (`lnReleaseWaitsForTail`), and pressing the lane
  again before then takes it back, so the LN keeps its head judgment. beatoraja drops the notes a chart puts inside a
  long note or at its tail, so it has no rule for them. Be-Music keeps them: when an LN has one, a release judged `GOOD`
  or better settles it at once, and the next press can hit that note. A `BAD` waits out the release margin (200 ms on
  PMS keys, none elsewhere) or the tail, whichever comes first. beatoraja 0.8.9 settled a `GOOD` or better at once and
  gave the head judgment to an LN whose tail came within the margin; a replay names the release its
  play followed (`play.rules.versions`, [Versioning](./replay.md#versioning)). Under `lr2` the head has no late `BAD`: it is missed
  once time moves past its late `GOOD` leg, and a press after that judges whatever else is in reach (OpenLR2
  `ProcLongnote`, LR2f.cpp:7542).
- Mode `2` (CN): the head scores immediately on the press. The tail is judged on the RELEASE — against the exact
  release instant, not the frame that noticed it — and contributes a second judgment. Holding past the end point
  is not yet a judgment: the player has until the tail's late window closes to let go. Still holding when it
  closes makes the tail a missed `POOR` (beatoraja's `CN end poor`); under `plugout` it is a `BAD`, as is a release
  before the tail's windows. The lane sound stops on release.
- Mode `3` (HCN): judged exactly as mode `2` (the tail on the release), plus beatoraja's gauge ticks
  (`JudgeManager` L289-L340, `HCNTickCounter`). From the later of the start point and the head's judgment (pressed, or
  missed) until the end point passes, a signed counter runs up while the lane gains — a key on it is down, or the
  tail was released at `GOOD` or better — and down otherwise. Each time it passes +200 ms the gauge gains one tick
  (beatoraja: `GREAT` ×0.5 of the judge table); each time it passes −200 ms it loses one (`BAD` ×0.5). The ticks
  keep running after an early release, so pressing the lane again before the end point gains once more. Only the note
  crossing the judge line ticks (`JudgeManager` L235-L242): one judged early waits until the one ahead of it on the
  lane has passed, and a head missed only after its end point passed has no ticks. AUTO SCRATCH lanes have none.
- Mode `4` (HLN): the head's judgment is held and confirmed once, at the end point, as an LN's. Letting go before it
  costs nothing under any ruleset: the note keeps its head judgment. The gauge ticks as for mode `3`, and after a
  release only a key that is down makes the lane gain, as there is no tail to have let go well.
- The tick is the ruleset's where it has one (`RulesetConfig.hcnTick`): `dx` and `plugout` gain a `PGREAT` and lose an
  empty `POOR`. `lr2` has none and takes beatoraja's, read off its own gauge (`DEFAULT_LONG_NOTE_TICK`).
- `plugout` has no back-spin scratch: a scratch still held when a mode `2` / `3` long note ends scores the tail a
  `PGREAT`. Under the other rulesets the next rule applies.
- Back-spin scratch (BSS): a mode `2` / `3` long note on a scratch lane (`isBackSpinScratch`) has its tail judged on a
  press from another input source instead of the release, as beatoraja does ("BSS終端処理", `JudgeManager` L351-L370).
  The press that hits the head records its [input source](#input-sources) (beatoraja's `sckey`); a later press on the
  lane from a different source — the turntable's other direction, the scratch's other key — judges the tail at once,
  its timing against the long-scratch-end windows (`POOR` outside them, no release margin), and plays the tail's
  keysound. A press from the head's own source is a re-press. A release settles nothing, with one exception under
  beatoraja (`scratchHoldsBySource`, `JudgeManager` L494-L511): a release of the head's source that would judge `POOR`
  against the long-scratch-end windows (too early for any of them) ends the note there as a `POOR`. DX Mode ignores
  every release. The gauge ticks of a hell-charge BSS still follow whether the lane is down. A tail never ended this way
  is a missed `POOR` once its late window closes, held or not. `lr2` takes the same rule without
  beatoraja's exception.
- Scratch LN under beatoraja: an LN (mode `1`) on a scratch lane remembers its head's source too, and only that source's
  release lets it go; a release from another source is ignored and the lane stays held (`JudgeManager` L522-L531).
- Under the other rulesets a scratch lane stays down while any of its sources holds it (`keepsScratchLaneDown`), as LR2
  reads the turntable's two directions as one button: a long note on it is let go when the last of them comes up. DX
  Mode and plugout4 document no rule of their own, so `dx` and `plugout` take LR2's. On a key lane the release of any key
  bound to it lets the long note go, as in LR2.

A release is settled at its own instant. The one exception is the ruleset's long-note release margin
(`longNoteReleaseMarginUs`, beatoraja's `longnoteMargin` / `longscratchMargin`): under beatoraja's PMS rule a release
that would score an early `BAD` or worse before the tail waits 200 ms (for an LN the timing is the head's when the head
was further off than the release, so a late `BAD` head settles at once), and pressing the lane again inside it resumes the hold as
if it had never been let go. When the late window of a mode `2` / `3` tail closes inside the margin, the tail is a missed `POOR`,
as one still held (`JudgeManager` L642-L676): it does under HELLJUDGE, which narrows the windows and not the margin. LR2, DX Mode, plugout and beatoraja's other modes have no margin. For input without release events (a terminal without the kitty
keyboard protocol) the engine infers the release: 120 ms after the key's last repeat, or 380 ms after the press that
hit the long note's head when no repeat followed.

A press on a lane whose long note is held (a second key bound to the lane, such as the turntable's other direction)
never judges another note on that lane: the lane's current note is the long note. A press from another source on a
back-spin scratch judges its tail (above). What any other press does is the ruleset's (`pressDuringLongNote`): `lr2` judges the LN's head
again when the press falls within its `BAD` window and charges an empty `POOR` otherwise (OpenLR2 `ProcLongnote`);
`beatoraja` ignores it as a re-press (`JudgeManager` L355-377), and `dx` and `plugout` do the same. Under `lr2` a press on a held
CN or HCN is an empty `POOR`, as its head is already judged.

#### Input sources

Every lane press and release comes from an input source (`InputSource`, `core/input-source.ts`): one key of a
keyboard, one button of a controller, a touch zone, or one rotation direction of a turntable. The replay records it as
the input's `source`, an id into its `play.inputSources` table (see [`replay.md`](./replay.md#input-sources)), so the
judge core, a replay and the replay simulator all key a scratch hold by the same source:

- A keyboard key is its own source, named by its first token (`keyboardInputSource`): a scratch lane's Shift, Ctrl
  (Option / Alt in a macOS terminal) and Space are three sources. A host passes no source for a key; the engine takes
  it from the tokens.
- The web player lets every held lane key go when the window loses focus, as beatoraja does. LR2 keeps the keys down and
  reads the keyboard again when it regains focus, but a page gets no `keyup` for a key let go in another window and
  cannot read which keys are down. A key still down after that counts from its next press. Gamepads are polled, so their
  buttons keep the state the browser reports.
- A touch zone is one source per lane (`kind: 'button'`, `device: 'touch'`, named by the lane's key token); the web
  player sends it on the touch lane's `lane-input` and `kitty-state` commands.
- A controller passes its source on the `lane-input` and `kitty-state` commands: a turntable is two sources, `up` and
  `down`, whether the device reports an axis or two buttons, and a host that turns an axis into presses names the
  algorithm in `recordReplay.analogScratch`. The web player reads standard-mapped Gamepads with the CS DualShock
  assignment: D-pad to key 1, L1 / Square / R1 / Cross / Triangle / Circle to keys 2–7, and L2 / R2 to the two
  turntable directions. Its source labels are generic button / turntable names, never a device id. A controller source
  also carries the pad's `Gamepad.id` as `deviceName`, which a replay keeps only when the player opts in
  ([Replays, Input sources](./replay.md#input-sources)); judging never reads it. A turntable that turned back between two
  polls presses its new direction before it lets the old one go, so the lane stays down through the turn.

  For USB arcade controllers, select the INFINITAS HID mode (including on compatible GAMO2/DJDAO PHOENIXWAN firmware)
  or a beatoraja mode that keeps its button layout.
  The browser must expose the controller through Gamepad API. Be-Music recognizes the INFINITAS VID/PID
  (`1ccf:8048`, also used by [arcin-infinitas](https://github.com/kinetic-flow/arcin-infinitas)) and the KONAMI
  Entry Model VID/PID (`1ccf:1018`) in `Gamepad.id`. It also recognizes product names for PHOENIXWAN
  (`Controller INF&BMS`), GAMO2 FP7 EMP, KONAMI IIDX Entry / Premium / Professional, and YuanCon Dx6th+.
  The name-based matches assume the INFINITAS layout and are pending hardware verification. The first seven buttons
  play keys 1–7, and the X axis is quantized to 256 positions and treated as a wrapping turntable encoder. Two ticks start or reverse the
  scratch, and 100 ms without a qualifying movement releases it. These thresholds are Be-Music policy.
  A controller's beatoraja mode can report a digital X axis instead: an end of the axis while the disc spins and the
  centre once it stops. Be-Music recognizes it by a jump between the centre and an end within one sample, and then holds
  the direction the axis points to, as beatoraja does with its analog scratch off. There is no option to set.
  See the [GAMO2 firmware guide](https://www.gamo2.com/en/firmware/) and
  [SnekBox's HID report definitions](https://github.com/dinsfire64/snekbox_firmware/blob/main/handlers/infinitas.h).

  The web player handles experimental raw Gamepad input events when the browser dispatches them. A timer requests
  a sample every 4 ms as a fallback and checks for stopped turntables and disconnected controllers. The browser
  and operating system determine the actual sampling interval.

  The select, decide and result screens read the same pads as their control buttons (`runtime/gamepad-menu.ts`), so
  a pad button does what the key it stands for does on the screen's key map (LR2's or beatoraja's, by the skin
  family). A standard pad keeps the play's keys and turntable; its Start is START, its Back (Share / Create) SELECT,
  and its D-pad is the arrow keys there instead of key 1. An IIDX controller's START and SELECT are its buttons 9 and
  10 (E1 / E2 on the INFINITAS layout, beatoraja's default controller START and SELECT); this follows the INFINITAS
  HID report order and is pending hardware verification. The first pad is 1P, the second 2P. A held turntable or
  D-pad repeats after 300 ms every 60 ms (Be-Music policy, as a held key repeats). A button already held when a
  screen comes is not a press on it, and a modal dialog or a text field takes the pads as it takes the keys.

**Single-source fallback.** With only one source on a scratch lane, beatoraja's strict rules would leave every BSS
unclearable: only another source ends one. A hold started by a source that has no counterpart on its lane therefore
plays a lenient rule: any fresh press on the lane ends the BSS, its own source's included, and a release settles
nothing (`hasScratchCounterpart`, `endsBackSpinScratch`). Which sources have a counterpart is a property of the source,
so a live play and its re-simulation always agree: a turntable direction always has the other direction, and every
keyboard scratch lane has at least two keys (`createLaneBindings` adds Ctrl or Option / Alt, and Space on 1P), so both
play strict; a touch zone, a controller button and an unknown source play lenient. A touch player clears a BSS by
tapping the scratch again at its tail. See [ADR 0040](./adr/0040-replay-input-sources.md) for the trade-off.

#### Scratch spin

A scratch press may also carry the way it turned the turntable, `'cw'` or `'ccw'` (`ScratchSpin`, recorded as the replay
input's `spin`), for display only: the turntable's animation, live and in a replay. A controller that reports rotation
sends the direction it turned; a keyboard uses odd-even, its scratch lane's keys alternating as the two directions
(`LaneBinding.inputKeys`, `createScratchSpinByToken`); a touch lane sends `spin: null`. Judging does not read it.

A long note the player never touched owes one `POOR` for the head, plus a second for the tail of a CN or HCN —
except under DX Mode and `plugout`, where the cancelled tail owes nothing.

The life of a long note in manual play, by its mode:

```mermaid
stateDiagram-v2
  state "waiting for the head" as Pending
  state "held" as Held
  state "let go, not settled" as Margin
  state "head missed" as Missed
  state "settled" as Done
  [*] --> Pending
  Pending --> Missed: head window passes
  Pending --> Held: head pressed
  Pending --> Done: DX Mode / plugout CN/HCN head BAD/POOR
  Held --> Margin: early release that waits
  Margin --> Held: pressed again
  Margin --> Done: margin elapses / LN tail passes
  Held --> Done: LN let go early
  Held --> Done: LN / HLN reaches its tail
  Held --> Done: CN / HCN released
  Held --> Done: BSS spun back
  Held --> Done: CN / HCN tail window closes
  Missed --> [*]
  Done --> [*]
```

### Auto Play

A long note starts keysound playback and lane holding display at the start point. An LN or HLN scores its one
`PGREAT` at the end point; a CN or HCN scores the head's `PGREAT` at the start point and the tail's at the
end point, as beatoraja's autoplay does. `AUTO` and `AUTO SCRATCH` score them alike.

### AUTO SCRATCH

`AUTO SCRATCH` is a mode that automatically processes only the scratch lane (`16` / `26`) with the manual judge strategy.
An LN or HLN scores its one `PGREAT` at the end point; a charge note scores its head's `PGREAT` at the start point and its tail's at the end point, as beatoraja's autoplay does. The scratch lanes are the play mode's (`scratch` lanes of the play-mode table), so channel `16` / `26` is an ordinary key in the 9 KEY BME-type layout and the keyboard modes. Under `plugout` the lane only sounds its notes: they are neither judged nor counted ([ADR 0044](./adr/0044-plugout-ruleset.md)).
