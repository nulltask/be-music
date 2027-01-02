[Japanese version](./fingerprint-spec.ja.md)

# Be-Music Fingerprint specification

> Status: implemented in `@be-music/chart-model` and recorded in replays (section 7). Algorithm version: `bmfp0`.

The Be-Music Fingerprint identifies a chart by **what the player plays and sees in the lanes**, not by the bytes of the file. Two chart files get the same fingerprint when they play the same, even if:

- one has no BGA, a different BGM, other keysounds, or other metadata;
- one was saved by editor A and re-saved by editor B (different line order, `#WAV` numbering, measure-position resolution, decimal precision).

A BMS chart and its bmson conversion have different fingerprints, because the `lr2` and `beatoraja` rulesets judge them with different windows (section 3.5).

Anything that changes judging, the gauge, timing, or how the notes look on their way down changes the fingerprint.

## 1. Two fingerprints

The play fingerprint includes `footPedalChannel` (`17` or `26`) for pedal charts, decided from the lanes that hold notes in the play. It excludes the path itself. The replay records `FOOTPEDAL` in `chart.laneMode`. Earlier fingerprints for these charts can differ.

For charts that can reach negative BPM through a branch, the play fingerprint adds `conditionalReversals`. Each path lists branch indices, decision times and the reversal time (or `null`) for replay verification: `{"blocks": [{"branch", "defaultBranch", "timeUs"}], "reversalTimeUs"}`, with JSON integers and times in microseconds. A child block whose parent took another branch has the time of that choice. The table covers up to 64 blocks and 256 paths, and up to 100,000 timing entries: the paths times the chart's BPM and STOP objects and measure lengths. It is omitted as a whole beyond any of these, and for a chart with a block that has no `#DEFAULT` branch, with a random draw or with header lines in its control flow. Affected fingerprints change. Older fingerprints cannot establish a reversal unique to an alternative branch.

Both documents hold the content of the `#DEFAULT` branches of `#CONDITIONAL` blocks. A measure length in a branch is left out when the measure begins before the block, because the decision cannot resize what was played.

| Name                  | Input                                                         | Use                                                                      |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Chart fingerprint** | The chart with its `#RANDOM` / `#SWITCH` structure unresolved | Identifying a chart file (song lists, tables, score databases)           |
| **Play fingerprint**  | The chart after every control-flow branch is chosen           | Identifying what one play actually played (replays, replay verification) |

Both are computed from two inputs:

1. the chart as Be-Music parses it (whose lane-mode inputs are its lanes, `#PLAYER 3`, the bmson keyboard/generic `mode_hint`, and the LRX `lanetype`; section 3.5), and
2. the chart's **file extension**, which is a lane-mode input (`.pms` makes a chart 9 KEY; section 3.5; Nanasi Groove 2's `.n2s`, a container around a `.pms` file, counts as `.pms`). An implementation must take it as an explicit input; any other or unknown extension counts as none.

How each fingerprint is made (sections 3 to 5):

```mermaid
flowchart TD
  src["parsed chart<br/>+ file extension"]
  src --> model["outcomes as deltas,<br/>factors, decision trees"]
  model --> chartDoc["chart document"]
  src -->|"resolve with<br/>the play's draws"| playDoc["play document"]
  chartDoc -->|"RFC 8785, SHA-256"| cfp(["chart fingerprint<br/>bmfp0:…"])
  playDoc -->|"RFC 8785, SHA-256"| pfp(["play fingerprint<br/>bmfp0:…"])
```

A chart whose every outcome plays the same — in particular a chart without control flow — has equal chart and play fingerprints.

Lane options such as MIRROR / RANDOM / DP flip are play options, not part of the chart, and are in neither fingerprint. A replay records them separately. The gameplay options a chart itself declares (`#OPTION 774:RANDOM_*`, judgment `774:CRAZY_*`, `774:NOTES_*`) are the chart's, so both documents carry them as `playOptions` (section 4).

## 2. What is included

| Included (affects play or what the lanes show)                                           | Excluded                                                                                                        |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Lane mode (5 / 7 / 9 / 10 / 14 / 24 / 48 KEY, `generic-N`)                               | Title, subtitle, artist, genre, `#PLAYLEVEL`, `#DIFFICULTY`, `#COMMENT`, `#TEXT`, `#PREVIEW`                    |
| Visible notes: position and lane                                                         | The sample a note plays (keysound assignment)                                                                   |
| Long notes: start, end, and mode (LN / CN / HCN / HLN); FREE ZONE notes                  | BGM (channel `01`), `#WAV`, `#EXWAV`, `#VOLWAV`, `#WAVCMD`, volume-change channels                              |
| Mines (`Dx` / `Ex`, bmson `mine_channels`): position, lane, and damage                   | BGA, layers, POOR image, `#BMP`, `#BGA`, `#SWBGA`, `#ARGB`, `#STAGEFILE`, `#BANNER`, `#BACKBMP`, video          |
| Bar lines (measure lengths, and whether bar lines are drawn at all)                      | Invisible notes (`3x` / `4x`, bmson `key_channels`; not judged), but for their part in the lane mode            |
| Initial BPM, BPM changes, STOP, `#STP`                                                   | `#LNTYPE`, `#LNOBJ`, and `5x` / `6x` as notations (the resolved long notes are included instead)                |
| SCROLL (`SC`) and SPEED (`SP`)                                                           | `#OPTION` except HDX LONGMODE and gameplay options, `#MIDIFILE`, `#PATH_WAV`, `#MATERIALS`, `#BASE`, `#CHARSET` |
| `#BASEBPM` (sets the reference BPM for hi-speed, so it changes how fast notes look)      | `#CHANGEOPTION` (see below)                                                                                     |
| Judgment rank: `#RANK`, `#DEFEXRANK`, bmson `judge_rank`, and `#EXRANKxx` changes (`A0`) | Anything a player does not draw in or over the lanes                                                            |
| `#TOTAL` / bmson `total`                                                                 |                                                                                                                 |

`#CHANGEOPTION` executes display-only operations: HI-SPEED and the visual families of [ADR 0032](./adr/0032-chart-authored-visual-families.md) and [ADR 0036](./adr/0036-chart-authored-skin-level-options.md). They are excluded, like the user's hi-speed. Other timed declarations are diagnosed without effect. If a future operation changes note placement or judging, its effective semantics must join the fingerprint with a version bump (section 5).

## 3. Normalization

The fingerprint is defined over **Be-Music's interpretation** of the chart. The parser decides which objects exist and which lane each sits on (bmson `x` through the play-mode table's `mode_hint` lanes), and the resolvers of the Resolved layer (`resolveChart`, see [Architecture](./architecture.md)) decide what is played: judged notes and long-note pairs, mines and their damage, BPM / STOP / `#STP` / SCROLL / SPEED, and the judge-rank and TOTAL facts. The fingerprint reads its items through those same resolvers, and this section describes how the result is turned into a canonical form: exact coordinates instead of beats and seconds (section 3.3), snapping (section 3.2), and the drops and ordering of sections 3.4 and 4. Where Be-Music's engine falls back to a default (sections 3.4 and 3.5), the fingerprint uses the same fallback, so two charts the engine plays alike get one fingerprint.

### 3.1 Exact numbers

Every number is handled as an exact rational. Decimal text from the file (`#xxx02`, `#BPM`, `#BPMxx`, `#STP`, `#TOTAL`, bmson numbers) is converted to a rational from its digits, never through a binary float. When only an IEEE 754 double is available, its shortest round-trip decimal text is used; the snapping of section 3.2 absorbs the difference.

### 3.2 Snapping (decimal values only)

Editors print the same intended value with different precision (`0.333333`, `0.3333`, `133.333`). **Only numbers written as decimals are snapped**: measure lengths and values. Positions are never snapped (section 3.3).

The rule, for a number `x`, a denominator limit `Q`, and a tolerance `t`: take the rational `a/q` with `1 ≤ q ≤ Q` nearest to `x`; if it is within `t` of `x`, the result is `a/q`, otherwise it is `x` itself, exactly. Ties go to the smaller `q`, then the smaller value. A value that already has a denominator of at most `Q` is its own result.

| What                                                                                                                                    | `Q`                                | Tolerance `t`                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------- |
| Measure length `L`, in 4/4 measures (`#xxx02`; bmson lengths too)                                                                       | 48, applied to the beat count `4L` | `1/4608` beat, absolute                  |
| Values: BPM, `#BASEBPM`, STOP length, bmson stop `duration`, `#STP` length, SCROLL, SPEED, `#EXRANK`, mine damage, `#TOTAL`, judge rank | 12                                 | `10⁻⁵ · \|x\|` (relative); `0` stays `0` |

A measure length is snapped on its **beat count**, with an absolute tolerance in beats, so a long measure does not widen the tolerance; the candidate must be positive.

Why these numbers:

- **Measure lengths.** Denominators up to 48 in beats cover every length written in 1/192 of a 4/4 measure (the BMS STOP unit) and thirds, fifths, sevenths and ninths of a beat. Two different candidates are at least `1/(48·47) = 1/2256` beat apart, and the tolerance `1/4608 = 1/(2·48²)` is less than half that, so a number is never within the tolerance of two candidates: the result does not depend on which side of a candidate a printing falls, and it is stable under any perturbation smaller than the tolerance. A length printed with at least 5 decimals (rounded or truncated), or 4 decimals rounded, snaps back to its intended small-denominator value.
- **Values.** Denominators up to 12 cover halves, thirds, quarters, … twelfths, so `133.333`, `133.3333` and `400/3` are one value, as are `166.667` and `500/3`, and `142.857` and `1000/7`. Candidates are at least `1/132` apart, so for `|x| < 379` at most one candidate is within the tolerance; above that, the nearest one wins, and an intended small-denominator value `r` is still recovered from any printing within `min(10⁻⁵·|x|, 1/264)` of it. A value printed with 6 decimals snaps back when `|x| ≥ 0.05`, with 4 decimals when `|x| ≥ 5`, and with 3 decimals when `|x| ≥ 50`.

Examples:

| Input                                   | Result                                                    |
| --------------------------------------- | --------------------------------------------------------- |
| measure `0.333333`, `0.3333`            | `1/3`                                                     |
| measure `0.333`                         | `333/1000` (3 decimals are 0.0013 beat off; not covered)  |
| measure `0.005208`                      | `1/192`                                                   |
| measure `0.142857`                      | `1/7`                                                     |
| measure `0.0001`                        | `1/10000` (no candidate near it; tiny lengths stay exact) |
| BPM `133.333`, `133.3333`, `133.333333` | `400/3`                                                   |
| BPM `142.857`                           | `1000/7`                                                  |
| BPM `149.99999999`                      | `150`                                                     |
| SCROLL `0.01`                           | `1/100`                                                   |

Known limits: a measure length or value whose intended denominator is above the limit (a measure of 137/960, a BPM of 1000/13) is kept exactly as written, so two printings of it with different precision differ. Values that differ by less than the tolerance from one small-denominator rational are treated as that rational even when the difference was intended.

### 3.3 Coordinates

- **Time** is a pair: the measure index and the exact position inside it (`0 ≤ p < 1`, in lowest terms). A position is never snapped:
  - a BMS object at cell `i` of a measure line with `n` cells is at `i/n`;
  - a bmson position `y` (in pulses) is mapped through `lines` with integer arithmetic: measure `m` spans `lines[m]` to `lines[m+1]`, and `p = (y − lines[m]) / (lines[m+1] − lines[m])`. Without `lines`, and past the last line, measures are `4 × resolution` pulses long. A stitched NONSTOP chart has no `lines` but measures of any length: a long note's end there counts its pulses along those lengths, to 1/9600 of a 4/4 measure. An LRX tick is read the same way, at 480 ticks per beat over the chart's measure ticks (`lrx.barTicks`), and an LRX long note's end is its start plus its length in ticks;
  - an `#STP xxx.yyy` is at measure `xxx`, position `yyy/1000`.
- Because positions are exact, two events of different times are never merged, so the order of a STOP and a note one cell apart is always kept.
- **BMS against bmson.** A BMS chart and its bmson conversion get the same notes and measures when every position (and long-note end) is exactly representable at the bmson resolution, i.e. when `i/n × (measure length) × 4 × resolution` is an integer for every object. At resolution 240 (960 pulses per 4/4 measure) `1/16`, `1/3` and `1/192` of a measure are representable; `1/7` is not, so a chart with septuplets converted at resolution 240 gets other positions than the original. There is no snapping that would make such charts equal without merging distinct positions.
- **Lanes** are the playable channels Be-Music assigns after its own mapping (`11`–`19`, `21`–`29`, and the extended 24 / 48 KEY channels `1A`–`1Z` / `2A`–`2Z`). A BMS `16` and the bmson `x` that Be-Music maps to `16` are the same lane. bmson `x` is mapped with the play-mode table: `beat-5k` / `beat-10k` put the scratch on x 8 / 16, and a chart with an unknown `mode_hint` whose lanes fit `beat-7k` is read as `beat-7k`. In a `.pms` chart with an object on `22`–`25` (or their `4x`, `6x`, `Ex`), objects on `18`, `19`, `16` and `17` are on `22`, `23`, `24` and `25`, those inside control flow included. The 24 / 48 KEY wheel up / down (`1P` / `1Q`, `2P` / `2Q`; bmson `keyboard-24k` x = 25 / 26 per side) are ordinary lanes like any key.

### 3.4 Events

- **Notes**: the judged notes, one per lane and position as Be-Music keeps them: in a BMS chart the object of the later line replaces earlier ones on `1x` / `2x` (an `#LNOBJ` object replaces no note; the objects at its position pair in line order), and a `5x` / `6x` long note wins over a tap; in bmson the first sound channel's note is kept, whatever its length. A note that starts after a long note of its lane and no later than its end is left out, and one left out covers nothing itself. In a BMS chart the lane is read in time order, and an `#LNTYPE 2` run covers no note at its end. In a bmson chart the sound channels are read in order, and a long note that would cover a note already placed is left out instead. FREE ZONE notes cover none, and LRX keeps all. A long note carries its end time and mode, both exact:
  - `#LNOBJ`: the end is the end object's own time; it pairs with the previous object of that `1x` / `2x` channel, as in Be-Music (an object at a tick that holds a `5x` / `6x` object resets the pairing);
  - `5x` / `6x`: `#LNTYPE 1` pairs consecutive objects of a channel and the end is the second object's time, or the time of an `#LNOBJ` object of the lane that comes between the two with no other `1x` / `2x` object before it (the second object then starts the next note); `#LNTYPE 2` runs end at the cell right after the run's last object. An omitted `#LNTYPE` uses Type 1;
  - bmson: the end is pulse `y + l`, mapped like any position.
  - Mode: bmson per-note `t`, else `info.ln_type`, else 1 (LN); LRX always 2 (CN); BMS valid explicit `#LNMODE`, else initial HDX LONGMODE (0 = CN, 1 = HCN), else 1; `#LNMODE 4` is KaleidBeat's HLN. A long note that ends on a KaleidBeat `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` object has mode 2, 3 or 4 whatever the chart's mode is. An end that does not come after its start leaves a normal note.
- **FREE ZONE**: in lane mode 5 / 7 / 10 / 14 KEY, unless `17` is the foot pedal, Be-Music plays an object of lane `17` / `27` (from `1x` / `2x` or bmson, not from `57` / `67`) as a one-beat FREE ZONE note, ignoring any `#LNOBJ` end or bmson `l` it has. Such a note is `{"m", "p", "lane", "fz": true, "ln": mode}` without `end`, where the mode is bmson `t`, else `info.ln_type`, else 1.
- **Judged zones** (KaleidBeat `SF`–`SI`, and bmson `free_zone_channels` read as `SG` / `SI`): each object is a note `{"m", "p", "lane"}` whose `lane` is its channel (`"SF"`, `"SG"`, `"SH"`, `"SI"`), with `"zoneEnd": true` when it is an `SF` / `SH` object whose value is the chart's `#LNOBJ` object. Objects of one channel at one position are listed once per `zoneEnd` value. They are listed in every lane mode and take no part in deciding it. The zones and their inner notes follow from these objects and the notes of lanes `16` / `26` ([KaleidBeat extensions, FREE ZONE](./research/kaleidbeat-extensions.md#free-zone)), so they are not listed themselves. The objects are listed as written: two charts whose objects differ but merge into the same zones get different fingerprints.
- **Mines** (`Dx` / `Ex`, bmson `mine_channels`): lane, position, and damage. Damage is bmson `damage` when present, else `0` for bmson; for BMS, the object value read in base 36 (base 62, case kept, in a `.bmd` chart), or `4` when that is not a valid non-zero pair. A lane has one mine per position, the one of the earlier line, and none at the position of a note or from the start to the end of a long note, both included; a FREE ZONE note covers its own position only, and a judged zone none. A note that starts where one of them does still covers what it does alone. Potions are never dropped this way.
- **Potions** (KaleidBeat `Fx` / `Gx`): listed among the mines, with the recovery as a negative damage. The recovery is a bmson `potion_notes` entry's `recovery`, else the object value read as a number in the chart's object-ID base (36, or 62 under `#BASE 62` and in a `.bmd` chart); an object that is not a valid non-zero pair is no potion. Dummy objects (`Hx`–`Ox`) and `ST` bar lines are left out ([KaleidBeat extensions](./research/kaleidbeat-extensions.md)).
- **BPM**: the initial BPM is a header value. Channel `03`, channel `08` with `#BPMxx`, and bmson `bpm_events` all become `bpm` events. A zero BPM is ignored, as in Be-Music. A `#BPMxx` that a BMS chart does not define is `-1`, as in LR2, and one that is empty or no number is `0`. A negative `#BPMxx` is kept with its sign: Be-Music plays it as LR2's reverse scroll. The sign of every negative change is kept, although only the first one anchors the reversal, so two charts that differ only in the sign of a later negative change get different fingerprints even though they play alike; the fingerprint errs toward telling charts apart rather than merging them.
- **STOP**: in beats. BMS `#STOPxx` is in 1/192 of a 4/4 measure (beats = value / 48); bmson `duration` is in pulses (beats = duration / resolution). A BMS STOP whose `#STOPxx` is zero, negative or undefined is `-1/48` beat, the time LR2 and the engine take back for it. Of several BMS `#STOPxx` at one time only the last in event order counts, as in LR2, beatoraja and the engine; bmson stops of one time **add up** into one `stop` event.
- **`#STP`**: an `stp` event in milliseconds; several `#STP`s of one time add up.
- **SCROLL / SPEED / EXRANK**: `scroll`, `speed`, and `exrank` events with their values. `exrank` events come from `#EXRANKxx` and from KaleidBeat's bmson `judge_rank_events`, and only for a positive value.
- When several BPM, SCROLL, SPEED, or `#EXRANK` changes share a time, only the one Be-Music applies is kept: the last in Be-Music's event order, which sorts events of one time by channel (so `08` wins over `03`) and, within a channel, by line order for BPM, SCROLL and SPEED (the later line wins) and by object value for `#EXRANK`.

Events that change nothing are dropped. These drops depend on the state in effect, so section 3.6 limits them in chart documents:

- a BPM change to the BPM already in effect (the initial BPM at first);
- a SCROLL change to the SCROLL already in effect (1 at first);
- an `#EXRANK` change to the value of the previous `#EXRANK` change (the first one is always kept: the rulesets treat it differently from `#DEFEXRANK`);
- bmson stops and `#STP` of length 0 (never created);
- SPEED keyframes whose removal provably leaves the speed curve unchanged. Be-Music interpolates SPEED **linearly in beats** between keyframes, and holds the first keyframe's value before it and the last one's after it, as in Bemuse and beatoraja 0.9.0. So the curve runs through a head keyframe of the first value at measure 0, position 0, whether or not the chart has a keyframe there. Within each maximal run of consecutive keyframes with equal values (the head included), only the run's first and last keyframe are kept, and the run at the end keeps only its first. The head itself is written only when its value is not 1, so a curve that is 1 throughout has no keyframes. Keyframes in the middle of a straight ramp are kept.

Bar lines: the measure count is the last measure that holds an included event, plus one, and only lengths that are not `1` are listed. Measures after the last included event are not part of the fingerprint. A bmson chart with an explicit `lines: []` draws no bar lines, recorded as `"barLines": false` in `measures`.

### 3.5 Header values and defaults

| Field      | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `laneMode` | Fingerprints pack `#4K`, `#6K` and `#8K` lanes into `generic-N`, the lanes of objects inside control flow included. Older replays may fail verification because earlier builds ignored these declarations. `resolveChartPlayVariant` (the engine's lane-mode rule) over the lanes that hold notes in the resolved chart (including long notes from `5x` / `6x`) or KaleidBeat potions and dummy objects (`Fx`–`Ox`, except their `x7`), the lanes of mines and invisible notes for the 2P side and the 6 / 7 key columns (a mine a note takes the place of included), the file extension (`.pms`), `#PLAYER 3`, the LRX `lanetype` (it names the mode whatever lanes are used: 0 → 7, 1 → 5, 2 → 14, 3 → 10, 4 → 9 KEY, 5 / 6 → 10 / 14 KEY), and the bmson keyboard `mode_hint` (`keyboard-24k` makes the chart 24 KEY and `keyboard-24k-double` 48 KEY whatever lanes it uses, so a keyboard chart on x ≤ 9 only is still 24 KEY; `generic-Nkeys` selects `generic-N` regardless of populated columns; other hints are ignored, as in `resolveChartPlayVariant`). The lanes in use decide the That-Which-Must-Not-Be-Named modes whatever the extension, so a `.bme` chart without a 6 / 7 key column is 5 / 10 KEY. Each play document has its own; see section 3.6 for chart documents. |
| `bpm`      | Initial BPM (`#BPM`; 130 without one; bmson `init_bpm`). A negative `#BPM` keeps its sign, as it plays as LR2's reverse scroll                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `baseBPM`  | `#BASEBPM`, or `null`. A `#BASEBPM` equal to `bpm` is `null`: Be-Music uses the initial BPM as the reference when `#BASEBPM` is absent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `judge`    | `{"bmson": v}` from the `judge_rank` of a bmson chart (`100` when absent or not positive); `{"exRank": v}` from a positive `#DEFEXRANK`; otherwise `{"rank": n}` from `#RANK`, `2` (NORMAL) when absent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `total`    | `{"bms": v}` from a positive `#TOTAL`, or the positive `total` of a v0.21 bmson, which is absolute too; `{"bmson": v}` from a positive bmson `total` other than 100; otherwise `null`, where the rulesets use their default TOTAL: a BMS chart without a positive `#TOTAL`, and a bmson chart whose `total` is absent, 0 or below, or 100 (100 % of the default)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

`#RANK` values every ruleset reads as NORMAL become `2`: integers outside 0–4, and non-integers that are `≤ −1`, between 2 and 3, or above 4 (LR2 truncates and reads anything outside 0–3 as NORMAL; beatoraja reads anything but the integers 0–4 as NORMAL). Other values, where the rulesets disagree, stay as written (`4`, `3.5`, `−0.5`).

`#RANK`, `#DEFEXRANK` and bmson `judge_rank` stay apart because the rulesets read them through different tables, so neither `#RANK 2` nor `judge_rank` 100 is interchangeable with `#DEFEXRANK 100` ([ADR 0077](./adr/0077-bmson-judge-rank-in-fingerprints.md)). Every bmson chart, and no other, therefore has a `bmson` judge rank, which tells a reader of the document its format. BMS `#TOTAL` and bmson `total` stay apart because the rulesets read bmson `total` as a percentage of a computed default; only the bmson value that means the default itself meets the BMS side, as `null`.

### 3.6 Control flow (`#RANDOM` / `#SWITCH`)

For the play fingerprint, control flow is resolved with the draws the play used (section 7), and the document is a play document.

For the chart fingerprint, the chart is treated as a function from **outcomes** to play documents. An outcome is the value of every `#RANDOM n` / `#SWITCH n` line with `n ≥ 2` (a **variable**, uniform on `1..n`); `#SETRANDOM`, `#SETSWITCH`, `#RANDOM 1`, and `#SWITCH 1` have one value.

#### 3.6.1 Evaluation

Lines are evaluated by Be-Music's one evaluator of the branch semantics (`evaluateControlFlow` in `@be-music/chart-model`, whose result the parser applies in `resolveBMSControlFlowWithDraws`): one stack of frames for the whole file; every `#RANDOM` / `#SWITCH` line draws its value whether or not it sits in an active branch; `#IF` / `#ELSEIF` compare with the innermost random frame on the stack; `#ELSEIF` / `#ELSE` / `#ENDIF` act on the innermost `#IF` frame anywhere on the stack; `#CASE` / `#DEF` / `#SKIP` act on the innermost switch frame; `#ENDIF` / `#ENDRANDOM` / `#ENDSW` remove the innermost frame of their kind (so a missing `#ENDIF` keeps its frame alive past `#ENDRANDOM`, as in the parser); and a header or object line is applied when the innermost `#IF` frame and every switch frame on the stack are active, so an `#IF` around another one does not count, as in LR2 and beatoraja. The chart of one outcome is the content outside control flow, then the applied lines in file order: definitions (`#BPMxx`, `#STOPxx`, `#LNOBJ`, `#BPM`, …) made in a branch therefore also apply to objects outside it, as in the parser. A header line in a branch that a later top-level line defines again (`overriddenByLaterHeader`) is never applied: header lines take effect in file order, as in LR2 and beatoraja. So do BPM, STOP, SCROLL and SPEED objects: of several at one position the later line counts, in a branch or not. The same goes for the lines that set one measure's length, and a line in a branch that a later line outside replaces is left out like such a header.

The values of a variable fall into **value classes**: one per label in `1..n` that some `#IF` / `#ELSEIF` (for a `#RANDOM`) or `#CASE` (for a `#SWITCH`) line compares it with, plus one class for every value no line names. Values of one class behave identically.

A **segment** is a stretch of control-flow lines from an empty stack back to an empty stack (or to the end of the file). Variables of different segments are independent.

#### 3.6.2 Deltas

The content outside control flow plays in every outcome. For one outcome of a set of segments, the **delta** is what the outcome changes in it: the notes, mines, timeline events, and non-`1` measure lengths it adds, those it removes, and the header values (`bpm`, `baseBPM`, `judge`, `total`, `player3`) it changes. Deltas are computed from the full chart of the outcome, so a branch that redefines `#BPM01` removes the outside `bpm` event that used the old value and adds one with the new value, and a long-note half in a branch pairs with the other half wherever it is. Deltas keep every event; the drops of section 3.4 that depend on the state in effect are applied only when an outcome's play document is composed.

#### 3.6.3 Factors

Segments whose outcomes can interact are evaluated together as one **factor** (over all their variables jointly). Two segments interact when any of these holds (computed over every line of the segments, whatever the outcome, and over the deltas of every outcome):

- one sets a definition or header value the other sets or uses: `#BPMxx`, `#STOPxx`, `#SCROLLxx`, `#SPEEDxx`, `#EXRANKxx` (used by objects of `08`, `09`, `SC`, `SP`, `A0` with that value), `#BPM`, `#BASEBPM`, `#RANK` / `#DEFEXRANK`, `#TOTAL`, `#PLAYER`, the length of one measure, `#LNOBJ` / `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` / `#LNTYPE` / `#LNMODE` / valid initial HDX LONGMODE (used by every lane object), a gameplay `#OPTION` (they compile in declaration order);
- they have a timeline object or delta timeline event of one type at one time (same-time changes collapse, a BMS STOP replaces another, and bmson stops and `#STP`s add up);
- they place an object on one lane at one position, or a delta note starts there (a lane keeps one judged note per position);
- in a **pairing stream** — `obj:<lane>`, the `1x` / `2x` objects of a lane when some `#LNOBJ`, `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` exists, or `ln:<lane>`, the `5x` / `6x` objects of a lane when it has any — their **reach** overlaps. A segment's reach in a stream runs from the last object of the stream outside control flow strictly before the earliest time the segment touches in it (its own objects there, and the starts and ends of its delta notes on that lane) to the first such object strictly after the latest one, or to −∞ / +∞ when there is none; reaches are closed intervals.

A `5x` / `6x` object also touches the `obj:<lane>` stream of its lane, because it resets the pairing there and an `#LNOBJ` object can end its note. A `1x` / `2x` object also touches the `ln:<lane>` stream, because a long note there can cover it. Two segments that both change `extensionLanes`, or both change `unjudgedLanes`, interact too, and so do two that place a mine at one position of a lane.

Interaction is transitive (union–find). For non-interacting factors, the play document of an outcome is the content outside control flow with every factor's delta applied, and the result does not depend on the order: the deltas are additive.

#### 3.6.4 Decision trees

Each factor becomes a reduced decision tree over its variables in file order: a node tests one variable, its branches partition the variable's values, and a leaf is a delta. Branches whose subtrees are equal merge, and a node whose branches all lead to the same subtree is that subtree; a variable the outcome does not depend on has no node. In the document a node is `{"random": "n", "branches": [...]}` — for `#RANDOM` and `#SWITCH` alike — and a branch is `{"values": [...], ...}` with either the leaf's delta (`"add"`, `"remove"`, `"header"`, each omitted when empty) or `"next"`, the node of a later variable. `values` lists the values as `"v"` or inclusive ranges `"low-high"`, ascending. Branches are sorted by their first value. Branches whose documents are equal are merged in the document as well.

Consequences: `#IF 1 A #ELSE B` and `#IF 1 A #IF 2 B` under `#RANDOM 2` give one document, as do a `#SWITCH` and the `#RANDOM` + `#IF` it is equivalent to; values whose branches play alike are merged whatever their labels; an outcome's probability is the product of `|values| / n` along its path. The values themselves are part of the document, so swapping which value plays which branch (`#IF 1 A` against `#IF 2 A`) changes the chart fingerprint, although it plays alike in distribution. Nodes do not record which `#RANDOM` line they test, only its range: the document describes the distribution of outcomes, and a replay's `randomDraws` identify the outcome of one play (section 7).

#### 3.6.5 Hoisting

Whatever every leaf of a factor has in common — the same added or removed item in every leaf (counted as a multiset), or the same header change — moves into the content outside control flow. A factor left with only empty leaves disappears. So content outside every `#IF` of a `#RANDOM` (which plays whatever the outcome), content repeated in every branch, and branches that only shuffle definitions without effect all reduce to the same document as their plain equivalents.

#### 3.6.6 The chart document

When no factor remains, the chart document is the play document. Otherwise the chart document is the content outside control flow plus `random`, the factor nodes sorted by their canonical JSON text (section 4), with these differences from a play document:

- `laneMode` is replaced by `"lanes": {"extension": ".pms" | null, "player3": bool}`, the lane-mode inputs, because the lane mode depends on the outcome (any other extension is `null`); a chart with a keyboard or generic `mode_hint` also has `"modeHint": "keyboard-24k" | "keyboard-24k-double" | "generic-Nkeys"` there, and the key is absent otherwise; an LRX chart whose `lanetype` names a mode also has `"lrxLaneType": n`; a chart with an outcome that can have a foot pedal also has `"footPedal"`, the channels that are the pedal in an outcome whose lanes allow it (`["17"]`, `["26"]` or `["17", "26"]`), and the key is absent when no outcome has a pedal; a chart with KaleidBeat potions or dummy objects also has `"extensionLanes"`, the lanes they use in ascending order, which a delta's `header` can replace; a chart with mines or invisible notes on the 2P side or on `18` / `19` also has `"unjudgedLanes"`, those lanes in the same form; an opaque factor may bring any note, so beside one the channels are those the content outside control flow does not rule out;
- `mines` keep those a note takes the place of, as the note may be in another branch;
- notes of lane `17` / `27` from `1x` / `2x` keep their long-note end and carry `"fz": "<mode>"`, the mode they get if the outcome's lane mode uses FREE ZONE;
- the drops of section 3.4 apply only to event types no factor changes (`bpm` also counts as changed when a factor changes the header `bpm`);
- `baseBPM` is `null` only when it is absent, or equal to `bpm` and no factor changes either;
- `measures.count` is one more than the last measure any outcome can hold an included event in: the events outside control flow, every object of an included channel and every `#STP` in control-flow lines, and the measure after a `5x` / `6x` object (where an `#LNTYPE 2` run can end). `measures.lengths` and the deltas list only lengths below it.

To compose the play document of one outcome from a chart document, start from its lists, apply the delta of the outcome's leaf of every node (remove, then add; header fields override), and normalize as a play document: lane mode from the resulting lanes, FREE ZONE, the mines that notes take the place of, the drops of section 3.4, the measure count.

### 3.7 Evaluation budget

The evaluation of a segment (section 3.6.1) explores outcomes value class by value class and merges the states that reach an `#ENDIF`, `#ENDRANDOM`, `#ENDSW`, or a variable's line with equal stacks (each random / switch frame's value counted only when a later line still compares it with that value). It costs one step per line processed per state plus the number of frames on the stack at that line, and one step per frame copied when a variable splits a state. A segment that needs more than 2²⁰ (1,048,576) steps, or whose outcome tree has more than 1024 paths, and a factor whose segments' path counts multiply to more than 1024, are **opaque**, as is a segment that declares `#4K`, `#6K` or `#8K` in a branch, because the declaration moves every lane of the chart: the factor is written as `{"opaque": "<hex>"}`, the lowercase hex SHA-256 of the RFC 8785 JSON array of the factor's control-flow lines (the parser's `bms.controlFlow` entries of its segments, in file order, without `wavLinesAbove`, which counts lines outside the factor). An opaque factor counts as changing every event type for the drops of section 3.6.6.

The result is deterministic, so the chart fingerprint of a chart is always defined, and never takes long: the budget is reached in well under a second. Equivalent writings of an opaque factor (reordered lines, renumbered `#WAV`s) do get different fingerprints. Real charts are far below the budget; it exists for adversarial input such as deeply nested or very long fall-through `#SWITCH` blocks. A segment is opaque too when it can move lanes outside it: one that declares `#4K`, `#6K` or `#8K`, or, in a `.pms` chart that has objects on `16`–`19` and none on `22`–`25` outside control flow, one with an object on `22`–`25`.

## 4. Canonical document

Play document (also the chart document when every outcome plays the same):

```json
{
  "v": "bmfp0",
  "laneMode": "7",
  "bpm": "150",
  "baseBPM": null,
  "judge": { "rank": "2" },
  "total": { "bms": "300" },
  "measures": { "count": "64", "lengths": [["12", "3/4"]] },
  "notes": [
    { "m": "1", "p": "0", "lane": "11" },
    { "m": "1", "p": "1/2", "lane": "16", "end": { "m": "2", "p": "0" }, "ln": "2" }
  ],
  "mines": [{ "m": "3", "p": "1/4", "lane": "13", "damage": "10" }],
  "timeline": [
    { "m": "8", "p": "0", "type": "bpm", "v": "400/3" },
    { "m": "9", "p": "0", "type": "stop", "v": "1" },
    { "m": "16", "p": "1/2", "type": "scroll", "v": "1/2" }
  ]
}
```

Chart document of a chart with control flow:

```json
{
  "v": "bmfp0",
  "lanes": { "extension": null, "player3": false },
  "bpm": "150",
  "baseBPM": null,
  "judge": { "rank": "2" },
  "total": null,
  "measures": { "count": "3", "lengths": [] },
  "notes": [{ "m": "1", "p": "0", "lane": "11" }],
  "mines": [],
  "timeline": [{ "m": "2", "p": "0", "type": "bpm", "v": "300" }],
  "random": [
    {
      "random": "2",
      "branches": [
        {
          "values": ["1"],
          "add": { "timeline": [{ "m": "2", "p": "0", "type": "bpm", "v": "200" }] },
          "remove": { "timeline": [{ "m": "2", "p": "0", "type": "bpm", "v": "300" }] }
        },
        { "values": ["2"], "add": { "notes": [{ "m": "1", "p": "0", "lane": "13" }] } }
      ]
    }
  ]
}
```

- Every number except those of `conditionalReversals`, counts and indexes included, is a string: an integer as `"n"`, any other rational as `"p/q"` in lowest terms with a positive denominator and the sign on the numerator (`"-3/4"`). No floats, exponents, or `+` signs. Flags (`fz` in play documents, `zoneEnd`, `player3`, `barLines`, the on/off `playOptions`) are JSON booleans.
- `notes` are sorted by `(m, p, lane)`, then by `end` (a note without one first), `ln`, `fz` and `zoneEnd`; `mines` by `(m, p, lane, damage)`; `timeline` by `(m, p, type, v)`; `lengths` by measure. `lane` and `type` compare as strings; numeric fields sort by value, not as text. Delta lists are sorted the same way.
- A field with no value is omitted (`end` / `ln` on a normal note, an empty delta list), except `baseBPM` and `total`, which are always present and may be `null`.
- `playOptions` holds the chart's compiled gameplay options (`compileChartPlayOptions` of its initial declarations: `random`, `judge`, `hellJudge`, `addMine`, `notes`, and KaleidBeat's `strictMine`), strings and `true` flags. It is omitted when the chart declares none, so such a chart keeps its fingerprint. In a chart document it is a header value: the top level holds the options outside control flow, and a branch's `header.playOptions` holds its outcome's options in full (`{}` for none). The Scoreboard reads it to check a replay's `chart.chartPlayOptions` ([ADR 0035](./adr/0035-chart-authored-notes-options.md)).
- The document is serialized with the JSON Canonicalization Scheme ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)): object keys sorted, no whitespace, UTF-8.

## 5. Output and versioning

```
bmfp0:<lowercase hex SHA-256 of the canonical JSON bytes>
```

The `bmfp0` prefix names the algorithm version. Fingerprints are only comparable within one version.

**`bmfp0` is the development version.** It is still being defined and may change without a version bump, so a `bmfp0` fingerprint is only guaranteed stable within one release of `@be-music/chart-model`: a store keyed by it (such as a scoreboard) must expect to discard its data when the definition changes. The first stable definition will be `bmfp2`, since replays recorded in October 2026 name `bmfp1`. [Versioning and migration](./versioning.md#3-plays-and-charts) says how scores move to a new version.

**From `bmfp2` on, any change that alters the document of an existing chart requires a new version** (`bmfp3`, ...): a change to what is included, to normalization, to the document schema, or to the **parser or Resolved-layer behaviour the fingerprint reads** (event creation, `#LNOBJ` / `#LNTYPE` pairing, one judged note per lane and position, the STOP and SPEED rules, lane mapping and lane-mode detection, control-flow semantics, engine fallbacks). The golden corpus test in `@be-music/chart-model` (`packages/chart-model/src/fingerprint-golden.test.ts`) pins exact fingerprints of representative charts so such changes cannot slip in unnoticed; under a stable version, updating a golden value means bumping the version.

## 6. Implementation notes

- `@be-music/chart-model` implements this specification (`packages/chart-model/src/fingerprint*.ts`):
  - `computeChartFingerprint(json, { chartPath })` / `computePlayFingerprint(json, { chartPath })` return `string` (`bmfp0:…`) synchronously. `chartPath` (a path, file name, or bare extension) is the lane-mode input of section 1 and is a required option (pass `undefined` when unknown). They hash with the small SHA-256 of `@be-music/shared-utils/hash`, so they run in Node and browsers alike and synchronous callers can use them.
  - `createChartFingerprintDocument` / `createPlayFingerprintDocument` build the canonical document, and `canonicalizeFingerprintDocument(document)` returns its RFC 8785 text.
  - `computePlayFingerprint` takes a chart without control flow, as `resolveBMSControlFlowWithDraws` (or `resolvePlayChart` in `@be-music/player-engine`) returns it. `computeChartFingerprint` takes the parser's unresolved output, whose `events` hold only the content outside control flow and whose `bms.controlFlow` holds the rest; a resolved chart carries no control flow, so it gets its play document.
  - The items are read with the Resolved layer's resolvers (`resolved-notes.ts`, `note-rules.ts`, `timing.ts`, `timelines.ts`, `resolved-chart.ts`), the same ones `resolveChart` is built from; `fingerprint-items.ts` adds only exact coordinates, snapping, FREE ZONE deferral for chart documents, and the per-bucket recomputation the chart model needs.
  - Outcomes are enumerated (`fingerprint-control-flow.ts`) with the frame operations of `evaluateControlFlow` (`control-flow.ts`), driven for every value class at once instead of for one set of draws, and turned into deltas, factors and decision trees (`fingerprint-delta.ts`, `fingerprint-chart-model.ts`). Differential tests check, for thousands of random charts with nested and malformed control flow, that every outcome composed from the chart model equals the play document of the chart `resolveBMSControlFlowWithDraws` resolves with the same draws, and that the outcome distribution of every chart document equals the parser's.
  - `matchChartDocumentOutcome(chartDocument, playDocument)` (`fingerprint-compose.ts`) tells a verifier without the chart file whether a play document is an outcome of a chart document: it composes the combinations of the document's branches (at most `CHART_DOCUMENT_OUTCOME_LIMIT`, 256, narrowing each factor to the branches whose added notes and mines the play document holds, a mine also where a note covers it, when there are more) and compares each with the play document as canonical JSON. It answers `outcome`, `not-an-outcome` (only when every combination was composed) or `undecidable` (an opaque factor, or too many combinations left). The Scoreboard uses it for verification layer L4 ([scoreboard.md](./scoreboard.md) section 5.3).
- A field the fingerprint does not know changes nothing, so two charts that play differently could share one unnoticed. `fingerprint-coverage.test.ts` therefore names every field of a chart, and every channel that holds no sound, as read or ignored, and checks each against the fingerprint. A new field fails the type check until it is there.
- The parser stores BMS values as numbers, so the shortest round-trip text of the stored double stands in for the decimal text (section 3.1). Raw strings the parser keeps (`#EXRANKxx`, `#STP`) are read from their digits.

## 7. Replays

The replay records the chart fingerprint of the chart as `chart.chartFingerprint`, the play fingerprint of what was played as `chart.playFingerprint`, and the play's `#RANDOM` / `#SWITCH` outcomes as `play.randomDraws`, its `RandomDraws` (see [replay.md](./replay.md)). The chart fingerprint is the one to group plays by: every play of a chart shares it, whatever its `#RANDOM` lines rolled. A verifier with the chart file re-resolves it with those draws (`resolveBMSControlFlowWithDraws(json, randomDraws)`, which rejects draws that were not drawn for the chart) and recomputes the play fingerprint with the chart's extension. `createReplayRecorder` in `@be-music/player-engine` computes both from the source chart — the chart as loaded, which a host that resolves `#RANDOM` or rewrites lanes itself passes as `recordReplay.sourceChart`, otherwise the chart the engine was handed — resolved with the play's draws for the play fingerprint, so lane options (RANDOM / MIRROR / DP FLIP) do not change either. Without a source chart the draws were drawn for, the play fingerprint comes from the chart the engine played and the chart fingerprint is omitted unless the play has no draws. Its lane-mode and foot-pedal input is the source chart's path, which the host passes as `recordReplay.chartPath`. Without it the recorder goes by the play: a FOOTPEDAL play counts as a pedal chart, then the engine's `laneModeExtension` applies, and without one a 9 KEY play stands in for `.pms`. The draws are the engine's `PlayerOptions.randomDraws`: every host draws once per play (`resolvePlayChart`) and hands the same draws to the engine, which records them, and a replay passes the log's draws back the same way.

## 8. Course fingerprint

A course (a dan course, an expert or NONSTOP course, a beatoraja course or a table's course) is identified by its **course fingerprint**, built on the chart fingerprints of its stages with the same rules as `bmfp`: what plays alike is written alike, the document is canonical JSON, and the version is part of both the document and the output.

```mermaid
flowchart LR
  input["kind, constraints,<br/>stage chart fingerprints,<br/>NONSTOP connections + placement"] --> doc["course document<br/>(normalized)"]
  doc --> jcs["RFC 8785 text"]
  jcs --> hash["bmcourse0:&lt;sha256&gt;"]
```

### 8.1 Document

```json
{
  "v": "bmcourse0",
  "kind": "nonstop",
  "constraints": [],
  "stages": ["bmfp0:…", "bmfp0:…", "bmfp0:…"],
  "nonstop": { "connections": ["cut-fit", "fade"], "placement": "intended" }
}
```

| Field         | Rule                                                                                                                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v`           | The version, `"bmcourse0"`.                                                                                                                                                                                                                                          |
| `kind`        | `grade`, `expert` or `nonstop` (`RulesetCourseKind`).                                                                                                                                                                                                                |
| `constraints` | The constraints as `normalizeCourseConstraints` reads them: beatoraja enum names (`MIRROR`) become table-header names (`grade_mirror`), unknown names are dropped, one per group is kept as beatoraja keeps it; then deduplicated and sorted.                        |
| `stages`      | Each stage's chart fingerprint (section 1), in stage order. A random course is keyed by the stages it drew.                                                                                                                                                          |
| `nonstop`     | NONSTOP courses only. `connections` has exactly one entry per seam (stages − 1): a connection listed after the last stage joins nothing and is dropped, and a seam the course does not name is `fade`, as the stitcher reads it. `placement` is `intended` or `lr2`. |

Left out, because they do not change what is played: the course name, the trophies, the `release` flag, and the stitching rule version a NONSTOP replay records (`nonstop.stitch`, so a fix to the stitching keeps the course's board; [replay.md](./replay.md#course-replays)).

### 8.2 Output and versioning

```
bmcourse0:<lowercase hex SHA-256 of the RFC 8785 text of the document>
```

Every value is a string or a list of strings, so the RFC 8785 text is the document with its keys sorted and no whitespace. Like `bmfp0`, `bmcourse0` is the development version and may change without a version bump; a course fingerprint also changes whenever a stage's chart fingerprint does. From the first stable version on, any change to the document of an existing course needs a new version. `packages/player-engine/src/replay/course-fingerprint.test.ts` pins golden values for this.

`createCourseFingerprintDocument(input)` and `computeCourseFingerprint(input)` in `@be-music/player-engine/replay` implement this section, with `canonicalizeJSONValue` and `sha256Hex` from `@be-music/chart-model`; `computeCourseReplayFingerprint(log)` reads the input from a course replay.

Initial HDX `charatbeatHDX:LONGMODE 0` / `1` contributes effective CN / HCN note types exactly as `#LNMODE 2` / `3`. Valid explicit LNMODE takes precedence. Conditional LONGMODE shares the LN dependency factor; raw OPTION spelling and HI-SPEED contribute no content. See [ADR 0027](./adr/0027-hdx-long-note-modes.md).
