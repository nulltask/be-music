[Japanese version](./beatoraja-skin.ja.md)

# beatoraja skin implementation notes

`@be-music/skin-beatoraja` parses beatoraja JSON and Lua skin themes into data that any renderer can use. `@be-music/player-browser` renders the skins with PixiJS. The terminal renderer skips beatoraja skins.

## Scope

- `@be-music/skin-beatoraja` reads `*.json` and `*.luaskin` entries for the play, select, decide, result, and
  course-result scenes.
- Theme assets are resolved from a dropped folder or in-memory file map. Paths are normalized against the entry
  script's directory; `*` wildcards (e.g. `play/background/*.png`) and case-insensitive lookup are supported.
- The 2-phase Lua evaluation contract used by beatoraja is honored: the entry runs once with `skin_config = nil` to
  return a header (`property[]`, `filepath[]`, and custom `offset[]` schemas) and a second time with the user's picks
  injected to return the full skin table.
- The package returns plain TypeScript objects. It does not create PixiJS objects, WebAudio nodes, or browser DOM UI.

## Skin formats

beatoraja themes ship two interchangeable entry formats:

| extension                     | format                                                                         | discovery                       |
| ----------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| `*.json`                      | static JSON skin tree (with optional trailing commas, which we strip)          | parsed eagerly via `JSON.parse` |
| `*.luaskin` + sibling `*.lua` | Lua 5.3 script that returns a skin table; uses `require()` for sibling modules | evaluated by Fengari, see below |

Both formats produce values matching `BeatorajaSkin` (full) and `BeatorajaSkinHeader` (selector-UI summary).

## Skin types

The numeric `type` field on every skin matches beatoraja's upstream `SkinType` enum. The package exports
`BEATORAJA_SKIN_TYPE` and the helpers `playVariantForSkinType` / `sceneForSkinType` so consumers can route entries
without hard-coding integer literals.

| code | label                | scene                            |
| ---- | -------------------- | -------------------------------- |
| 0    | `PLAY_7KEYS`         | play (`'7'`)                     |
| 1    | `PLAY_5KEYS`         | play (`'5'`)                     |
| 2    | `PLAY_14KEYS`        | play (`'14'`)                    |
| 3    | `PLAY_10KEYS`        | play (`'10'`)                    |
| 4    | `PLAY_9KEYS`         | play (`'9'`)                     |
| 5    | `MUSIC_SELECT`       | select                           |
| 6    | `DECIDE`             | decide                           |
| 7    | `RESULT`             | result                           |
| 8    | `KEY_CONFIG`         | other                            |
| 9    | `SKIN_SELECT`        | other                            |
| 10   | `SOUND_SET`          | other                            |
| 11   | `THEME`              | other                            |
| 12   | `PLAY_7KEYS_BATTLE`  | play (unsupported battle layout) |
| 13   | `PLAY_5KEYS_BATTLE`  | play (unsupported battle layout) |
| 14   | `PLAY_9KEYS_BATTLE`  | play (unsupported battle layout) |
| 15   | `COURSE_RESULT`      | course-result                    |
| 16   | `PLAY_24KEYS`        | play (`'24'`)                    |
| 17   | `PLAY_24KEYS_DOUBLE` | play (`'24d'`)                   |
| 18   | `PLAY_24KEYS_BATTLE` | play (unsupported battle layout) |

## Lua sandbox

`evaluateBeatorajaLuaSkin()` runs the entry script under a hand-built sandbox built on Fengari. The standard
libraries the reference theme uses (`base`, `table`, `string`, `math`) are exposed, and `utf8` is left open too;
`package`, `io`, `os`, `debug`, and `coroutine` are taken out. `loadfile`, `load`, `loadstring`, and `collectgarbage` are nilled out, and
`dofile` is replaced by a version that only resolves files inside the theme bundle (for example
`dofile(skin_config.get_path("Play/lua/sp/info.lua"))`), so a malicious skin can't reach beyond its own theme files.

`require()` is reimplemented on top of a registry of preloaded module sources. The host registers every `.lua`
in the entry script's directory and its sub-directories (and one level up — beatoraja themes occasionally split helpers into a parent
`play_parts.lua`). Modules are cached so a `require()` call always returns the same table on subsequent invocations.
beatoraja's `timer_util` / `event_util` helper modules are built in and can be required without shipping them.

`os.clock()` reads the host-provided scene clock in seconds, so delayed Lua draw predicates (including WMII_FHD key beams and key flashes) advance with rendering. Limited `os` and `io` stand-ins are restored after the standard libraries are removed. Process operations remain inert (`os.execute` and `os.getenv` return nil).

beatoraja gives a skin real files through `io.open` [V] ([SkinLuaAccessor](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/lua/SkinLuaAccessor.java#L318-L370)). Be-Music has no file system to give, so as a platform policy `io` works on files kept in memory for one Lua runtime, which is one evaluation of one skin scene ([`lua-io.ts`](../packages/skin-beatoraja/src/lua-io.ts)):

- A file exists once the skin has written it, and reads back what was written. `os.remove` and `os.rename` act on the same files.
- Opening a file the skin never wrote for reading fails as Lua specifies (`nil`, a message, error number 2), and `io.lines` on it raises an error, so a skin's existence check and its `pcall` paths see that there is no file. A handle used after `close`, or against its mode, reports the failure too.
- Nothing is persisted and no real file is read: a history or rotation list a skin keeps starts empty on every scene. Skins that write without checking `io.open`'s result (ModernChic's result screen does) keep running.
- `luajava` stays an empty stand-in: `bindClass` and `new` return empty tables, so a method call on them is a Lua error the skin can catch with `pcall`.

The browser wires `main_state.event_index(id)` to the same image-index resolver as `image.ref` ([lane judgment values](#lane-judgment-values) included). MODE/SORT and LNMODE are zero based; HS-FIX and CLEAR use beatoraja's index ordering. `main_state.set_timer(id, start)` writes only custom animation timers 10000–19999, with starts in microseconds. `main_state.timer_off_value` stops one. Lua and numeric destination timers observe writes in the same frame. Invalid writes return false; protected engine/scene timers are unchanged. Custom timer state belongs to one skin instance.

Result timers 150–152 start at entry for JSON/Lua skins. Play skins receive score thresholds 348–352, authoritative HCN active/damage timers and POMYU character timers. `PlaySceneOptions.scoreTargets` supplies optional `bestEXScore` and `targetEXScore` (zero when absent); the player supplies its chart record. Beatoraja's normal ending waits five chart seconds after the last note/event, raises MUSIC_END (908), then waits `finishmargin` before fade-out. The existing engine loop drives that gate through pauses, speed changes and seeks. A chart's `#CHARFILE` character replaces the skin's 2P-side `pmchara[]` character: its `.chp` motions run on the POMYU timers, whose lengths come from the file, and types 1–5 draw its background, name, face and icon images. The skin's own character packs still draw as static sprites. See [historical commands](./research/historical-bms-commands.md#follow-ups).

Bitmap font pages use the shared browser image decoder, including TGA sheets that browsers cannot decode natively.

The two-phase contract:

```lua
local t = require("play24main")
if skin_config then
  return t.main()
else
  return t.header
end
```

Pass `skinConfig: undefined` for the first phase and a populated `BeatorajaLuaSkinConfig` for the second
(`loadBeatorajaSkin()` takes a `BeatorajaSkinConfig` and passes it on).

## Conditional groups

`if`/`values` and `if`/`value` blocks inside any element list can be flattened to a flat element stream with
`flattenBeatorajaElements()`. Each normalized entry carries the active `if` op-codes so the renderer can gate
visibility at runtime via `isElementVisible()`. Negative codes are treated as negation (the op must NOT be active).

## Element normalization

The package keeps the loaded skin tree close to upstream, then exposes typed normalizers for renderer work.
Normalizers live under `src/elements/` and cover image, imageset, value, float-value, text, slider, note, judge,
judge graph, gauge, gauge graph, BPM graph, timing visualizer, timing distribution graph, song list, custom event,
direction (the `angle` of graph and slider elements), destination, PM character, and generic graph elements.

Destination normalization carries keyframes, offsets, op gates, and interpolation data in renderer-independent
objects. Value and image helpers resolve `divx` / `divy` cell math, carry-forward frames, and loop wrapping so a
renderer can sample the current frame without reinterpreting the source JSON or Lua tables.

## Asset resolution

`resolveBeatorajaPath()` resolves a `path` field relative to its entry skin file. `..` segments are honored, slashes
are normalized, and lookup is case-insensitive — beatoraja themes shipped from Windows often differ in casing from
the strings authored in skin files.

`expandBeatorajaWildcard()` expands `*` patterns used in `source[]` / `filepath[]` into their sorted matches.
`bundleBeatorajaSources()` applies the user's `filepath[]` selection (`filepathOverrides`) when present; otherwise the
first sorted match is picked deterministically.

## Theme discovery

`discoverBeatorajaTheme()` walks a file map and produces a `BeatorajaTheme` whose fields point at the per-scene
entries. Play skins are grouped by variant (`'7' / '5' / '9' / '10' / '14' / '24' / '24d'`). When multiple entries
cover the same slot, JSON entries win over Lua entries, `skin/default/` wins over community skins, and lexicographic
order resolves the final tie. Errors are collected as `BeatorajaThemeDiscoveryWarning[]` instead of aborting
discovery so a single bad skin can't break the whole theme.

`pickBeatorajaPlaySkinVariant(playSkins, desired)` picks the variant whose skin plays a chart: the chart's own, or else
the first variant down its fallback list that the theme ships. `pickBeatorajaPlaySkin` returns that variant's entry,
and the web player picks through the same list (`pickBeatorajaPlayableSkinVariant`). beatoraja itself never falls back
across play modes: each mode loads its own configured skin or that mode's built-in default. Its one reuse across modes,
offering an LR2 7 KEY / 14 KEY skin for 5 KEY / 10 KEY, puts 7 first in the 5 KEY list and 14 first in the 10 KEY one.
The other lists try the That-Which-Must-Not-Be-Named and POPN variants before the keyboard ones for an That-Which-Must-Not-Be-Named or POPN chart, and the other keyboard
variant first for a keyboard chart.

## Scene mapping

`@be-music/skin-beatoraja/scene` maps the family-neutral scene models of `@be-music/player-scene-model` to a beatoraja
skin's vocabulary: which ops are lit, what each number and text reads, which timers start and stop, the gauge, the
graphs and the live offsets ([ADR 0002](./adr/0002-scene-model-package.md)). It is the beatoraja state resolution that
used to live next to the renderer in `@be-music/player-browser`; the select, decide, play and result family views read it
(the play view through its play bridge).

```mermaid
flowchart LR
  subgraph models["@be-music/player-scene-model"]
    play["PlayState · engine frame"]
    result["PlayResult"]
    entry["LibraryEntry · list options"]
    chart["LibraryChart · load progress"]
    course["CourseView"]
  end
  subgraph mapping["@be-music/skin-beatoraja/scene"]
    playR["play resolvers"]
    resultR["result resolvers"]
    selectR["select resolvers"]
    decideR["decide resolvers"]
    courseR["course ids"]
  end
  ids["beatoraja ids<br/>ops · numbers · texts · timers<br/>gauge · graphs · offsets"]
  view["play / select / decide / result view"]

  play --> playR
  result --> resultR
  entry --> selectR
  chart --> decideR
  course --> courseR
  playR --> ids
  resultR --> ids
  selectR --> ids
  decideR --> ids
  courseR --> ids
  ids --> view
```

The mapping is pure and deterministic. It reads no clock and keeps no state between calls: the chart time, the wall
clock, the time the player has run and the frame rate come in as inputs, and a judgment's or a frame's timers come
back as data. A few results are kept per input object (the bars per note breakdown, the course view per library course,
the early / late counts per timing list), so a frame that asks again gets the same array. `pnpm run check` holds the
subpath to the runtime-neutral and deterministic lint rules, and a test checks that it loads neither the Lua VM nor the
skin parser.

| Screen | Reads                                                                         | Resolvers                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Play   | The play state, the engine's latest frame, the chart's facts, the clock       | `resolveBeatorajaPlayNumber` (the number table), `resolveBeatorajaPlayText`, `resolveBeatorajaPlayStartOps`, `resolveBeatorajaPlayScoreOps`, `resolveBeatorajaCoverOps`, `resolveBeatorajaJudgeEffect`, `resolveBeatorajaLaneTimers`, `resolveBeatorajaFrameTimers`, `resolveBeatorajaSeekTimers`, `resolveBeatorajaGaugeState`, the graph, slider, judge-graph and judge-state resolvers, `writeBeatorajaPlayOffset` |
| Result | A `PlayResult`, the final gauge, the chart's `#TOTAL` and note kinds          | `resolveBeatorajaResultNumber`, `resolveBeatorajaResultOps`, `resolveBeatorajaResultText`, the result gauge and graph resolvers                                                                                                                                                                                                                                                                                       |
| Select | The focused `LibraryEntry` and its chart's facts, the list options, the clock | `resolveBeatorajaSelectBarOps`, `resolveBeatorajaSelectNumber`, `resolveBeatorajaSelectText`, `resolveBeatorajaSelectRefValue`, `resolveBeatorajaSelectGraphValue`, `resolveBeatorajaSelectSliderValue`                                                                                                                                                                                                               |
| Decide | The `LibraryChart` about to be played, the play's loading progress            | `resolveBeatorajaDecideOps`, `resolveBeatorajaDecideNumber`, `resolveBeatorajaDecideGraphValue`                                                                                                                                                                                                                                                                                                                       |
| Course | A `LibraryCourse` (a bar) or a `CourseView` (a running course)                | `resolveBeatorajaCourseBarOps`, `resolveBeatorajaCourseStageOps`, `resolveBeatorajaCourseText`                                                                                                                                                                                                                                                                                                                        |
| Sounds | The theme's file map                                                          | `discoverBeatorajaSystemSoundPaths`, `discoverBeatorajaSelectBGMPath`, `pickBeatorajaThemeBGMPaths`                                                                                                                                                                                                                                                                                                                   |

The play and result number tables share one score table (`resolveBeatorajaScoreNumber`): the score and its rates, the
combo, the judgment counts and their early / late split, the gauge and the chart TOTAL. The play adds the hi-speed, the
lane covers, the white and green numbers, the BPM at the playhead, time and the clock. As in beatoraja, the lane cover
and LIFT numbers (14 / 314) are the heights the player set, on or off. Only the current white and green numbers
(312 / 313) follow the `#SCROLL` and `#SPEED` in effect, after the play's scroll modifier, and they read 0 while `#SCROLL`
is zero or negative; the variants (1312-1327) use neither ([§2.10](./format-compat-bms.md#210-scroll-and-speed)).
312 / 313 leave the lane cover out while it is off, but the "lane cover on" variants (1312 / 1313 and every fourth id after
each) always take off the cover the player set. While the drawn covers slide to a new setting, which they do not in
beatoraja, 312 / 313 are the only numbers that follow the slide. The result adds the timing mean and deviation and reads
every number it does not cover as 0. The select screen does not use the score table: it reads the focused chart's facts, 0
for the play's main live numbers (the score, EX score, rate, combos, gauge and judgment counts), and nothing for the
rest. The decide screen does not use the score table: it reads the chart's `#PLAYLEVEL`, its listed BPM on the BPM numbers
and the loading progress (165), and 0 for every other number. On the select and decide screens the main BPM (92) is the
one the play shows, the BPM the most judged notes sit at (`resolveChartMainBPM` in `@be-music/chart-model`), which the
caller passes in (`mainBPM`); without it they read the header BPM.

### Timers as data

A change of the play returns the timers it starts and stops (`BeatorajaTimerChanges`): `start` restarts each timer
now, `startOnce` starts each unless it already started during the play (the failure, each side's end of notes, the full
combo, the full gauge), and `stop` turns each off so what is gated on it hides. The caller stamps them on its own clock
and keeps the once-only set; the beatoraja play view's bridge (`BeatorajaPlayBridge`) does this.

```mermaid
sequenceDiagram
  participant P as play view
  participant B as play bridge
  participant M as scene mapping
  participant V as skin view
  P->>B: frame with a judgment
  B->>M: resolveBeatorajaJudgeEffect
  M-->>B: ops, timers to start
  B->>B: light ops, stamp timers
  B-->>V: ops, timer starts, now
  V->>B: number / text / graph refs
  B->>M: resolveBeatorajaPlayNumber, …
  M-->>V: values
```

### Lane judgment values

Each lane has a judgment value, which picks its key beam and bomb images: refs 500-509 for 1P and 510-519 for 2P, lane 0
being the scratch (`VALUE_JUDGE_*`). The values and the moments they change are beatoraja's [V]
([`JudgeManager`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L671-L672)):

| Value   | The last thing on the lane                                                   |
| ------- | ---------------------------------------------------------------------------- |
| 0       | Nothing yet, or a press that judged nothing                                  |
| 1       | PERFECT                                                                      |
| 2 / 3   | GREAT, FAST / SLOW                                                           |
| 4 / 5   | GOOD, FAST / SLOW                                                            |
| 6 / 7   | BAD, FAST / SLOW                                                             |
| 8       | The head of an LN, until its tail is judged                                  |
| 10 / 11 | An empty POOR (beatoraja's MISS), early / late for the nearest note in reach |
| -1      | None: the play's mode lacks the lane                                         |

- The value has no time limit: it stays until another event of the table happens. A missed POOR leaves it as it is, and
  so does a press while a long note is held.
- A judgment on time or without a timing (AUTO PLAY) takes the SLOW value. A CN or HCN shows its head's judgment while
  it is held.
- `beatorajaLaneJudgeValue` and `initialBeatorajaLaneJudgeValues` give the values. Lua's `main_state.event_index` reads
  the same ones. Screens other than the play read 0.

Every image list goes by one rule, whatever its ref, as beatoraja's
[`SkinImage`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinImage.java#L127-L136)
does [V] (`imageListIndex`): a value past the end shows image 0, and a negative value hides the element. The default key beam `{ keybeam-w, keybeam-w-pg }` therefore lights on
PERFECT alone, and an empty POOR leaves it unlit.

An `image[]` with a `len` above 1 is such a list too, as in beatoraja's
[`JsonSkinObjectLoader`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/json/JsonSkinObjectLoader.java#L49-L66)
[V] (`imageRefFrame`):

- Its `divx` × `divy` cells are split, in order, into `len` groups of the same size. `ref` picks the group, and `timer`
  and `cycle` animate the cells inside it: a clear lamp of 3 × 11 cells with a `len` of 11 flashes through the three
  cells of the lamp's row.
- Cells left over by the division never show. With a `len` above the number of cells the groups are empty, and the image
  is not drawn ([`SkinSourceImage`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinSourceImage.java#L44-L47)).
- With a `len` of 1 or less, or none, `ref` does nothing and every cell animates.
- An image inside an `imageset[]` animates every cell as well: only the imageset's own `ref` or `value` is read
  ([L74-L91](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/json/JsonSkinObjectLoader.java#L74-L91)).

Be-Music differs from beatoraja in these points:

- When a press that judges a note and a second press that judges nothing fall in one drawn frame, the lane keeps the
  judgment, because the view takes a frame's presses before its judgments.
- beatoraja has no seek. After one, every lane starts at 0 again, or at 8 when an LN is held across it.
- LR2's judgment can charge an empty POOR while a long note is held; beatoraja's ignores the press. The lane then takes 10
  or 11, timed against the head of the long note.
- beatoraja has neither an HLN nor a foot pedal. An HLN counts as an HCN, and a pedal chart has the lanes of the skin's
  layout.
- The refs of the lanes from 10 up on 24 KEYS (1510-1699) are not wired and read 0.
- An `imageset[]` slot whose image is missing shows the first image that loaded; beatoraja hides it.

### Judgment timing on the judge plate

Each judge plate shows how early or late its latest judgment was, in two ways [V]: the FAST / SLOW ops (1242 / 1243 for
1P, 1262 / 1263 for 2P, 1362 / 1363 for POPN 9 KEY's third plate) and the timing numbers (525, 526 and 527), in whole
milliseconds, positive when early. beatoraja writes the timing with every judgment, POORs included
([`JudgeManager`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L688-L691)), and the ops
([`BooleanPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/BooleanPropertyFactory.java#L234-L248))
and the numbers
([`IntegerPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/IntegerPropertyFactory.java#L909-L917))
both read it:

| Latest judgment                  | Op           | Number                                |
| -------------------------------- | ------------ | ------------------------------------- |
| PERFECT                          | Neither      | The press against the note            |
| GREAT, GOOD, BAD                 | FAST or SLOW | The press against the note            |
| A missed POOR                    | SLOW         | How long ago the note passed, below 0 |
| An empty POOR                    | FAST or SLOW | The press against the nearest note    |
| Any of these, less than 1 ms off | Neither      | 0                                     |

- A PERFECT of AUTO PLAY is 0 ms off, as beatoraja's is.
- Only this display and the [lane value](#lane-judgment-values) use the timing of an empty POOR: Be-Music counts it as
  neither FAST nor SLOW, and the timing graphs and the automatic judge timing leave it out.
- `resolveBeatorajaJudgeEffect` gives a judgment's `timing`, and the bridge keeps it for each plate.

Be-Music differs from beatoraja in these points:

- A mine, which beatoraja shows on no plate, leaves the plate's timing as it was.
- A seek, which beatoraja lacks, clears the ops and sets the numbers to 0.
- An empty POOR that LR2's judgment charges while a long note is held is timed against the head of the long note, as its
  [lane value](#lane-judgment-values) is.

### Judgment image on the judge plate

A `judge[]` entry has an image per judgment, in the order PERFECT, GREAT, GOOD, BAD, POOR, MISS. Each plate draws the one
of its own latest judgment [V]
([`SkinJudge`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/SkinJudge.java#L98-L113)):

- A missed POOR draws the fifth image (POOR) and an empty POOR the sixth (MISS). A skin without the sixth draws nothing.
- `expandBeatorajaJudgeDestinations` gates the images on the plate's judgment ops (241-246, 261-266, 361-363). beatoraja
  has no op for the BAD, POOR and MISS of POPN 9 KEY's third plate, so Be-Music gates those on ops of its own
  (`BEATORAJA_OP.P3_JUDGE_BAD`, `P3_JUDGE_POOR` and `P3_JUDGE_MISS`), which a skin cannot rely on.

### Behaviour notes

- Ops 230-240 are the 1P gauge's tenth (240 a full gauge) and 1240 is lit while the gauge would clear (above 0 and at
  its border or more), as beatoraja's `GaugeDrawCondition` / `Gauge.isQualified` and LR2 read them (#430).
- Number 101 (`SCORE2`) is the EX score, as beatoraja's `createScoreProperty` and LR2's 101 read it; 100 (`POINT`) is the
  displayed score (#430).
- The rates are beatoraja's `ScoreDataProperty`: 102 / 103 the EX score over the notes judged so far during a play (100 %
  before the first), 115 / 116 over every note; a result reads both over every note. Each is truncated to hundredths.
- A `graph[]` with a `type` of 0 or more is a bar that shows one value from 0 to 1, as beatoraja's
  [`SkinGraph`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinGraph.java#L86-L107)
  draws it [V]; a line over the chart is an element of its own (`gaugegraph[]`, `bpmgraph[]`). Three types follow
  [`FloatPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/FloatPropertyFactory.java#L291-L302):
  - 110 (`scorerate`) is the EX score as a rate of every note, on a play and on a result. A result of a chart without
    notes fills it, as 115 / 116 read 100 % there.
  - 115 (`targetscorerate`) is the EX score the target ends the chart with, as the same rate, on a play. Without a target
    it is 0.
  - 107 (`level_hyper`) is a tenth of the level of the HYPER chart under the cursor on the select screen, whatever the
    key mode, and 0 on any other bar and screen. A level above 10 fills the bar; beatoraja draws it past the bar's box.
- The judge-state graph (`judgegraph[]` type 1) moves a note to its judgment when the judgment takes the note. An empty
  POOR takes none, so it leaves the graph as it was, in a play and in the graph a seek rebuilds. beatoraja's
  `SkinNoteDistributionGraph` reads each note's state, which `JudgeManager.updateMicro` sets only for a judgment that
  `JudgeProperty.judgeVanish` marks.
- Number 420 reads the engine's `emptyPoor` count (beatoraja MISS); 426 reads POOR + MISS and 427 reads BAD + POOR + MISS. Results use `judgedPoor` when LR2's displayed POOR already includes empty POORs. The early / late rows (421 / 422) read the `MISS` entry, else POOR's; the play bridge passes an empty `MISS` entry, so those rows read 0 during a play.
- A result reads its max combo as the combo (104) too.
- On a result, numbers 71, 75 and 76 (and their copies 171, 174 and 177) are the finished run's EX score, max combo and
  BP, as beatoraja's `createScoreProperty`, `createMaxComboProperty` and `createMissCountProperty` read
  `AbstractResult.getNewScore()`; on LR2 they are the best record's. The BP is `ScoreData.getMinbp()`: BAD, POOR and
  empty POOR (beatoraja's MISS), plus the notes a run that ended early never judged (`BMSPlayer.createScoreData`). It is
  the BP the run's best record keeps, and a course result's also counts the stages the run never reached
  (`courseRun.missCount`). A play reads its running EX score on 71 and its max combo on 75, and 0 on 76.
- A result compares the run with the player's best record from before it (`BeatorajaResultInput.previousBest`), as
  `AbstractResult.getOldScore()` does: the record's EX score (150, 170), max combo (173), BP (176) and clear lamp (371,
  as a number and as an image's `ref`), and the run less the record (152 and 172, 175, 178), which is negative for a
  worse run. Without a record the EX score and the lamp read 0 (NO PLAY), 152 and 172 the run's whole EX score, and 173,
  175, 176 and 178 draw nothing; so do they for a record that keeps no max combo or BP. 183 / 184 and the graphs 112 and
  113 are the record's EX score as a rate of every note, 0 without a record. A course result compares the run
  with the course's record, and a stage's with its chart's. The player reads the record before the run updates it
  (`MusicResult` / `CourseResult.updateScoreDatabase`), and a run that keeps no record, such as a replay or AUTO, is
  compared with the stored one.
- The same record lights a result's ops: the rank of its EX score over the chart's notes (320 AAA … 327 F, one of them),
  and whether the run beat or equalled its EX score (330 / 1330), max combo (331 / 1331), BP (332 / 1332) and score rate
  (335 / 1335), each on its own. 335 and 1335 are beatoraja's `OPTION_UPDATE_SCORERANK` and `OPTION_DRAW_SCORERANK`, but
  they compare the rates (`getNowRate`, `getBestScoreRate`) and not the letters, so they follow 330 and 1330. beatoraja
  compares a first play with an empty `ScoreData`, whose EX score and max combo are 0 and whose `minbp` is
  `Integer.MAX_VALUE`: a first play lights 332 always, 330, 331 and 335 (1330, 1331 and 1335 for a score or a max combo
  of 0), and 327, the rank of a record of 0. What a record leaves out, as one that keeps a lamp alone does, compares the
  same way. A chart without notes lights no rank and neither 335 nor 1335.
- On a play and a result, 72 is the highest EX score (the notes × 2) and 155 / 156 the rate over every note, as 115 / 116.
  154 is the EX score left to the next rank on 27ths, or to the highest EX score from AAA on
  (`beatorajaNextRankDistance`), as `ScoreDataProperty.getNextRank`: the rate over every note picks the rank, and the
  distance is taken over the notes judged so far. beatoraja reckons it in `float`, and Be-Music rounds as it does, so a
  few distances are 1 more than the exact one.
- During a play, the 1P rank ops (200-207) and their "now" copies (340-347) rank the EX score over the notes judged so
  far, which is 100 % before the first note, so a play starts on AAA, as beatoraja's `createNowRank` reads
  `ScoreDataProperty.nowrate`; a chart without notes lights none (#430).
- The generic rank ops (220-227) light every rank the EX score reaches over the chart's notes (`beatorajaGenericRankOps`),
  as beatoraja's `BooleanPropertyFactory` asks `ScoreDataProperty.qualifyRank` (`rate >= border / 27`): an AAA lights
  all eight, any score lights F, and a chart without notes lights none. `computeGenericRankOp` names the highest one.
- The replay slots ([replay.md](./replay-browser.md#replay-slots)): on the select screen ops 196 / 197 (slot 1 empty / holding a
  replay), 1196 / 1197, 1199 / 1200 and 1202 / 1203 (slots 2-4) follow the bar under the cursor and 1205-1208 the slot
  picked, and the replay buttons (19, 316-318) replay their slot; on a result screen each slot lights its none, exists or
  saved op (196-198, 1196-1204) and the replay buttons save into it (`resolveBeatorajaSelectReplayOps`,
  `resolveBeatorajaResultReplayOps`, `beatorajaReplayButtonSlot`), as beatoraja's `createReplayProperty` and
  `getReplayEventConsumer` do. A tap on a result skin's button acts on it and does not also press on.
- A theme's `resultclose` and `course_close` sounds (`pickBeatorajaThemeBGMPaths`'s `resultClose` / `courseClose`) close
  a result and a course result. beatoraja has no sound for saving a replay.
- A few LR2 ids mean something else to beatoraja (`IntegerPropertyFactory`, `BooleanPropertyFactory`,
  `StringPropertyFactory`): number 92 is the main BPM (LR2's internet-ranking place), op 400 the CONSTANT option (LR2's
  key-config page), and beatoraja defines no numbers 38-41 or 93-94, no texts 17-29 and no op 34, so they read nothing
  (0 on the result and decide screens) (#430).
- Op 400 (CONSTANT) is lit on the select and play screens while the player has
  [Visual CONSTANT](./play-options.md#visual-constant) on (`resolveBeatorajaConstantOps`). As beatoraja's
  `BooleanPropertyFactory` reads the player's play config, it stays lit in a course whose `NO_SPEED` constraint stops
  CONSTANT drawing (#776).
- A play with LR2 SILENT [automatic judge timing](./play-options.md#judge-timing-and-automatic-adjustment) draws no
  `judge[]` display, judgment words or combo digits, as the built-in and LR2 play screens draw none
  (`resolveBeatorajaJudgeDisplayOps`). beatoraja has no SILENT; LR2 hides NOWJUDGE / NOWCOMBO there (#917).
- Blend codes 4 and 9 blend with beatoraja's factors (`Skin.java` L663-L664 [V]): code 4 multiplies the destination by
  the source colour and code 9 writes `src × (1 − dst)`, which is not an absolute difference (0.25 at src = dst = 0.5).
  An opaque texel's colour matches beatoraja exactly on WebGL and WebGPU. beatoraja blends straight colour into a
  window whose alpha is never shown, while Be-Music blends premultiplied colour into a transparent canvas, so two
  things are adapted: a transparent texel leaves the destination as it was (beatoraja blends in whatever colour it
  stores, which premultiplied colour no longer has), a translucent one lands between the two, and both codes write
  coverage as the normal blend does instead of beatoraja's alpha, which would punch a hole through the canvas. See
  `skin/beatoraja/blend.ts` and its tests for the equations (#1194).

### Known gaps

- During a play the best record reaches only the score timers (348-352): its EX score (150, 170), the difference from it
  (152, 172), its score rate (183, 184, and graphs 112 and 113) and its other numbers (76-89) read 0 or nothing, and its
  rank ops (320-327) and the ops that compare the rate with it (335, 1335) are never lit.
- The target reaches only the score timers, numbers 121-123 and graph 115 of a play: its other numbers (108, 128, 135,
  136, 151, 153, 157, 158), and all of them on a result, read 0 or nothing. So do graph 114 on a play and graphs 114 and
  115 on a result, and the ops that compare the run with it (336, 1336 and 352-354) are never lit.

## Browser player wiring

`@be-music/player-browser` ships `loadBeatorajaThemeFromFiles()` to wrap dropped browser `File[]` objects into a
`BeatorajaThemeBundle`. Hosts then load each scene's skin entry with player-browser's `loadBeatorajaSceneKit()`
([player-browser.md](./player-browser.md#beatoraja-skin-and-theme-support)), which calls `loadBeatorajaSkin()` from this
package twice (a header pass, then the skin with the player's options; once when the host already holds the options), `bundleBeatorajaSources()` for `source[]`,
`loadBeatorajaTexturesFromBundle()` for Pixi textures and `loadBeatorajaFonts()` for CSS or bitmap fonts, and keeps
them per entry. The state lives in parallel with LR2 theme state, so the player can hold both theme formats at once.

The browser renderer uses `BeatorajaPlaySkinView` as the shared view for select, decide, gameplay, and result
skins. The family views read `TEXT`, `NUM`, `OPTION`, timers, gauges and graphs from the [scene mapping](#scene-mapping) and
provide the runtime-specific parts themselves: chart images, note layers, BGA layers, audio and the result histories.
The select, decide, play and result screens are player-browser's beatoraja family views, made with `createSelectScene`,
`createDecideScene`, `createPlayScene` and `createResultScene` ([player-browser.md](./player-browser-scenes.md#the-select-screen)): they
draw the sessions' frames through the select, decide and result resolvers, the result view reading a `PlayResult`
directly, and read beatoraja's scene timers off each frame. The select view reads the browse position's list options for
the MODE and SORT image sets (`BEATORAJA_KEYS_FILTERS` and `BEATORAJA_SORTS` give their order, `beatorajaKeysFilterIndex`
and `beatorajaSortIndex` an option's place); its buttons come back to the select session as intents. The option buttons
step the play options as beatoraja's select screen does (`resolveBeatorajaOptionButton`): LNMODE (308) the LN MODE,
`optiondp` (54) OFF / FLIP / BATTLE / BATTLE AS, and 75, 78, 340, 341, 350-353, 360 and 361 the display-timing
auto-adjust, gauge auto shift, judgment algorithm, bottom shiftable gauge, EXTRA NOTE depth, mine, scroll and long-note
modes and 7 TO 9. RANDOM 1P / 2P (42 / 43) step Random 1P / Random 2P through beatoraja 0.8.9's ten slots in its
order: `Random.OPTION_GENERAL` (OFF, MIRROR, RANDOM, R-RANDOM, S-RANDOM, SPIRAL, H-RANDOM, ALL-SCR, RANDOM-EX,
S-RANDOM-EX) unless the focused chart is PMS, else `Random.OPTION_PMS` (OFF, MIRROR, RANDOM, R-RANDOM, S-RANDOM, SPIRAL,
H-RANDOM, CONVERGE, RANDOM_PLAYABLE, S_RANDOM_PLAYABLE). A choice from the other list steps on from its slot, and one
beatoraja does not offer (SCATTER, …) reads as slot 0. The label images read the same options, the RANDOM labels showing
the slot (`resolveBeatorajaPlayOptionIndex`). PLAY and PRACTICE (315)
start in the regular and the practice mode. The LNMODE image shows the player's LN MODE on the select and decide
screens and the played chart's long-note mode on the play and result screens, as beatoraja's does.
The play view draws through `BeatorajaPlayBridge`: the play's state is the play session's `PlayState`, and the bridge
applies the ops and timers the mapping resolves for each frame, judgment and lane action
([player-browser.md](./player-browser-scenes.md#the-play-screen)).

The browser gameplay path mounts every chart variant the parser discovers — `5`, `7`, `9`, `10`, `14`, `24`, and
`24d`. The keyboard modes address their lanes through the `1000`-block timer bases upstream's `play24main.lua` uses
(`bomb_1p_key10 = 1010`, …), which `runtime-ids.ts` already exposes.

## Compatibility boundary

The parser is intentionally permissive:

- Unknown skin types are surfaced as `'other'` and don't trigger an error.
- JSON trailing commas (`,]`/`,}`) are stripped before parsing.
- Lua tables that mix integer and string keys are returned as records (string-keyed objects); the array-vs-record
  decision uses the strict "all keys are 1..N integers and `#t == N`" rule.
- Conditional groups (`if`/`value(s)`) without `value` or `values` are dropped silently (they're no-ops in the
  reference theme).

The package does not run beatoraja's own `SkinObject` registry — it just exposes the raw skin tree and the
helpers a renderer needs to build PixiJS scenes on top.
