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

| extension                     | format                                                                                       | discovery                       |
| ----------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------- |
| `*.json`                      | static JSON skin tree (with optional trailing commas, which we strip), in UTF-8 or Shift_JIS | parsed eagerly via `JSON.parse` |
| `*.luaskin` + sibling `*.lua` | Lua script that returns a skin table; uses `require()` for sibling modules                   | evaluated by Fengari, see below |

Both formats produce values matching `BeatorajaSkin` (full) and `BeatorajaSkinHeader` (selector-UI summary).

## Skin types

The numeric `type` field on every skin matches beatoraja's upstream `SkinType` enum (0-18); 19 is an addition for FOOTPEDAL play. The package exports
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
| 19   | `PLAY_FOOTPEDAL`     | play (`'fp'`)                    |

## Lua sandbox

`evaluateBeatorajaLuaSkin()` runs the entry script under a hand-built sandbox built on Fengari. `base`, `table`,
`string`, `math`, `utf8` and `coroutine` are open. `package`, `io`, `os`, `luajava` and `dofile` are replaced by versions
that reach only the theme's own files (for example `dofile(skin_config.get_path("Play/lua/sp/info.lua"))`), so a
malicious skin can't reach beyond them. `load` and `loadfile` take Lua source, never bytecode, and a chunk they load sees
the sandbox's globals, or the table it is given ([`lua-load.ts`](../packages/skin-beatoraja/src/lua-load.ts)).
`loadstring` is nil, as in beatoraja, whose LuaJ 3 has none. `debug` holds `getmetatable` alone, and `collectgarbage` does
nothing.

A script may run 100,000,000 instructions while the skin loads, and a function 10,000,000 in one call of a frame
([`lua-limits.ts`](../packages/skin-beatoraja/src/lua-limits.ts), `BeatorajaLuaInstructions`). The count goes on inside
coroutines and loaded chunks, `pcall` does not stop it, and a function that ran over is not called again. The work inside
one library call, such as `string.rep` with a huge count, is not counted. beatoraja has no limit: this is a Be-Music
policy, so that a skin cannot hang the tab. The real skins tried need about 214,000 instructions to load.

beatoraja runs skins on LuaJ, a Lua 5.2, and Fengari is a Lua 5.3. Where a skin can tell them apart, the sandbox behaves
as LuaJ:

- A whole number that fits 32 bits is an integer however it came about, so `"img_" .. 10 / 2` is `img_5`. A sum or a product past 32 bits goes on as a float instead of wrapping around, a remainder of zero is NaN, and a number with a fraction prints as a Java `float` (`0.33333334`).
- A function that wants an integer truncates a fraction (`string.format("%d", 3.7)` is `3`).
- `pairs` and `next` go through the array of a table in order, then through its other keys. LuaJ takes those by their hash; the sandbox takes them in the order they were added.
- `table.sort` sorts as LuaJ's heap sort does: entries that compare equal end up in its order, and a comparison function that contradicts itself raises no error.
- `0xFFFFFFFF` is 4294967295, and a `for` that ends at the largest integer ends there.
- A backslash before a character that starts no escape stands for the character (`"\("` is `(`), where 5.3 refuses the whole script. `\u` is no escape either.
- `os.time` takes a date table, and `os.difftime` is there.
- `math.pow`, `atan2`, `cosh`, `sinh`, `tanh`, `ldexp` and `frexp` and the `bit32` library are there. What only 5.3 has, such as `//` and `utf8`, works too.

The numbers and the escapes are a patch of the `fengari-web` bundle, which [`patch-fengari.ts`](../packages/skin-beatoraja/scripts/patch-fengari.ts) makes; the rest is in [`lua-base.ts`](../packages/skin-beatoraja/src/lua-base.ts).

The table a skin returns is read as beatoraja's `LuaSkinLoader` reads it. A list takes the values of all its keys, so a gap, or a name among the entries (`dst = { {...}, stretch = 1 }`), loses none of them. A number a function returns may come in quotes, and any value that is no number counts as 0. A timer is off only at `timer_off_value` or when its function fails, so a start before the scene's own still counts as on.

`require()` follows LuaJ's steps ([`lua-package.ts`](../packages/skin-beatoraja/src/lua-package.ts)): `package.loaded`,
the modules beatoraja provides (`main_state`, `timer_util`, `event_util`, `luajava`), `package.preload`, then the files
`package.path` leads to. `package.path` starts as LuaJ's default and the entry's folder, written from beatoraja's working
directory (`skin/<theme>/?.lua`), and a skin may add to it. A module no path finds is looked up by name among the
`.lua` files the host registered: the entry's directory, its sub-directories and one level up. `package.searchpath`
works too, and a module that requires itself fails as in LuaJ.

`os.clock()` reads the host-provided scene clock in seconds, so delayed Lua draw predicates (including WMII_FHD key beams and key flashes) advance with rendering. Limited `os` and `io` stand-ins are restored after the standard libraries are removed. Process operations remain inert (`os.execute` and `os.getenv` return nil).

beatoraja gives a skin real files through `io.open` [V] ([SkinLuaAccessor](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/lua/SkinLuaAccessor.java#L318-L370)). Be-Music has no file system to give, so as a platform policy `io` reads the theme's files and keeps what a skin writes in memory ([`lua-io.ts`](../packages/skin-beatoraja/src/lua-io.ts)). The host hands the same ones to every screen of a theme (`LoadBeatorajaSkinOptions.writtenFiles`):

- What the skin wrote comes first and the theme's own file second, the order of beatoraja's skin preview. Opening a theme's file to append or update copies it to memory. A host has to load a file before the skin for `io` to find it; the web player loads `.txt` and `.csv` with the scripts and images. `os.remove` and `os.rename` act only on what the skin wrote.
- Reading a line leaves out its carriage returns, as beatoraja's LuaJ does.
- Opening a file that is in neither for reading fails as Lua specifies (`nil`, a message, error number 2), and `io.lines` on it raises an error, so a skin's existence check and its `pcall` paths see that there is no file. A handle used after `close`, or against its mode, reports the failure too.
- What a skin wrote is there on its next screen, and for the theme's other skins, until another theme is loaded or the page is closed: ModernChic's side menu comes back as it was left. Nothing is persisted, and no file outside the theme is read. A host that passes no files gives each evaluation its own, empty. Skins that write without checking `io.open`'s result (ModernChic's result screen does) keep running.
- `luajava` knows `java.io.File`, as a view of the theme's files and of what the skin wrote: `exists`, `isFile`, `isDirectory`, `listFiles`, `getName`, `getPath` and `mkdir(s)` ([`lua-java-file.ts`](../packages/skin-beatoraja/src/lua-java-file.ts)). It also knows `com.badlogic.gdx.Gdx`, the `Input` of `Gdx.input` with its `Keys` and `Buttons`, and `com.badlogic.gdx.controllers.Controllers`, which lists no controller. Another class is an empty table, so a method call on it is a Lua error the skin can catch with `pcall`; beatoraja raises an error on the class itself.
- `skin_config.file_path` maps each `filepath[].name` to the name of the file or folder picked, as in beatoraja.

`main_state` answers the calls of beatoraja's `MainStatePropertyLuaApiExporter` ([`lua-main-state.ts`](../packages/skin-beatoraja/src/lua-main-state.ts)) from the same resolvers as the skin's elements, by id or by property name: `option`, `number`, `float_number`, `text`, `event_index`, `timer`, `offset`, the score, the best record and the rival, the gauge, and the volumes. `event_index(id)` is the image index of `image.ref` ([lane judgment values](#lane-judgment-values) included); MODE/SORT and LNMODE are zero based, and HS-FIX and CLEAR use beatoraja's order. `set_timer(id, start)` writes only the custom animation timers 10000–19999, in microseconds, and `timer_off_value` stops one; the elements see the write in the same frame, an invalid one returns false, and the engine's timers never change. Custom timers belong to one skin instance. What a browser skin must not reach is refused the way beatoraja refuses it when it is off: HTTP, `open_url`, the equalizer and the effects.
`key_pressed`, `mouse_x`, `mouse_y` and the calls beside them read the keyboard and the pointer of the frame, with libGDX's key names and codes. The pointer counts from the bottom left of the skin's canvas and reads -1 until it first moves. `input_pressed` reads the lanes held, during a play only. The view passes plain values (`BeatorajaLuaInput`), and the skin listens to nothing itself.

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

## Names and scripts as texts

Where beatoraja takes a property, a text is the property's name (`"draw": "autoplay_on"`, with `!name` for its opposite,
[`property-names.ts`](../packages/skin-beatoraja/src/property-names.ts)) and, when it is none, a Lua script
(`"value": "number(71) .. \"!\""`, [`lua-scripts.ts`](../packages/skin-beatoraja/src/lua-scripts.ts)). A Lua function may
also stand inside an `op` list.

- In a JSON skin the calls of `main_state`, `timer_util` and `event_util` are globals beside `skin_config`, and an id in
  quotes is a script.
- In a Lua skin they come from `require`, an id in quotes is an id, and events go by name too.
- A `draw` or an entry of `op` may also be a condition of [bmz-player's](#bmz-players-ids): `number(id)` or
  `event_index(id)` compared with a number, and `option(id)`, joined with `&&` (`"number(19062) >= 10 && number(19062) <
  100"`, [`bmz-conditions.ts`](../packages/skin-beatoraja/src/bmz-conditions.ts)). It reads the same in a Lua skin and a
  JSON skin. beatoraja cannot run a text with `&&`, so no script of its skins changes.
- A script that does not compile leaves the property out and warns in the console.

## Custom numbers, includes and clips

- **`number[]`** (beatoraja 0.9): `{ name, min, max, def }` in whole numbers. Limits the wrong way round are swapped, and
  the default is kept within them. The player sets the value in the Numbers tab of the skin options, and the skin reads
  it in `skin_config.number[name]`.
- **`include`**: `{ "include": "parts/play.json" }` stands for the entries of that file in a list, or for the object or
  list it replaces. The path is relative to the file that names it. A missing file stands for nothing, and an included
  file may include others. The JSON is read again when the path goes through a `filepath` the player picks. As in
  beatoraja, `category`, `number`, `bpmgraph`, `hiddenCover`, `liftCover` and `pmchara` take none.
- **`clip_x`, `clip_y`, `clip_w`, `clip_h`** of a keyframe cut the destination, with y up, and move between keyframes like
  the other fields. The clip also limits where a button can be clicked; in beatoraja the whole rect stays clickable.
- **`offsetcenter`** 1-9, placed as on a numeric keypad, is the point that stays put when an offset changes the size. 0 is
  the middle. On the `notes` destination it also makes a note grow on the beat around its own middle, offsets included,
  and moves the falling and the hidden notes by the offsets, as in beatoraja 0.9.0.
- **Fonts** take a `type` (0 a bitmap font, 1 and 2 distance fields) and a `fallback` (paths, or `{ path, type }`).
- **`overflow`** of a text: 0 lets it run over its box, 1 squeezes it and 2 cuts it at the box. A `wrapping` text ignores it.

## Conditional groups

A JSON skin's conditions name the options the player picked, and `resolveBeatorajaSkinConditions()` takes or drops them as
the skin is loaded, as `JsonSkinSerializer` does: wherever the skin has a list, and in the place of `note`, `gauge`,
`songlist`, `bga`, `practice` and `skinpreview`, where the first branch that holds stands for the object. The header pass
leaves them alone.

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

A value of another type than its field is converted as beatoraja converts it (`src/elements/convert.ts`): a number may
come in quotes (`r = "10"`), and a text may come as a number or a boolean, printed with the digits of a `float`.

## Asset resolution

`resolveBeatorajaPath()` resolves a `path` field relative to its entry skin file. `..` segments are honored, slashes
are normalized, and lookup is case-insensitive — beatoraja themes shipped from Windows often differ in casing from
the strings authored in skin files.

`expandBeatorajaWildcard()` expands `*` patterns used in `source[]` / `filepath[]` into their sorted matches.
`bundleBeatorajaSources()` applies the user's `filepath[]` selection (`filepathOverrides`) when present; otherwise the
first sorted match is picked deterministically.

## Theme discovery

`discoverBeatorajaTheme()` walks a file map and produces a `BeatorajaTheme` whose fields point at the per-scene
entries. Play skins are grouped by variant (`'7' / '5' / '9' / '10' / '14' / '24' / '24d' / 'fp'`). When multiple entries
cover the same slot, JSON entries win over Lua entries, `skin/default/` wins over community skins, and lexicographic
order resolves the final tie. Errors are collected as `BeatorajaThemeDiscoveryWarning[]` instead of aborting
discovery so a single bad skin can't break the whole theme.

`pickBeatorajaPlaySkinVariant(playSkins, desired)` picks the variant whose skin plays a chart: the chart's own, or else
the first variant down its fallback list that the theme ships. `pickBeatorajaPlaySkin` returns that variant's entry,
and the web player picks through the same list (`pickBeatorajaPlayableSkinVariant`). beatoraja itself never falls back
across play modes: each mode loads its own configured skin or that mode's built-in default. Its one reuse across modes,
offering an LR2 7 KEY / 14 KEY skin for 5 KEY / 10 KEY, puts 7 first in the 5 KEY list and 14 first in the 10 KEY one.
The other lists try the That-Which-Must-Not-Be-Named and POPN variants before the keyboard ones for a That-Which-Must-Not-Be-Named or POPN chart, and the other keyboard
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
back as data. A few results are kept per input object (a polyline per graph array, the course view per library course,
the early / late counts per timing list), so a frame that asks again gets the same array. `pnpm run check` holds the
subpath to the runtime-neutral and deterministic lint rules, and a test checks that it loads neither the Lua VM nor the
skin parser.

| Screen | Reads                                                                         | Resolvers                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Play   | The play state, the engine's latest frame, the chart's facts, the clock       | `resolveBeatorajaPlayNumber` (the number table), `resolveBeatorajaPlayText`, `resolveBeatorajaPlayStartOps`, `resolveBeatorajaPlayScoreOps`, `resolveBeatorajaCoverOps`, `resolveBeatorajaJudgeEffect`, `resolveBeatorajaLaneTimers`, `resolveBeatorajaFrameTimers`, `resolveBeatorajaSeekTimers`, `resolveBeatorajaGaugeState`, the graph, slider, judge-graph and judge-state resolvers, `writeBeatorajaPlayOffset` |
| Result | A `PlayResult`, the final gauge, the chart's `#TOTAL` and note kinds          | `resolveBeatorajaResultNumber`, `resolveBeatorajaResultOps`, `resolveBeatorajaResultText`, the result gauge and graph resolvers                                                                                                                                                                                                                                                                                       |
| Select | The focused `LibraryEntry` and its chart's facts, the list options, the clock | `resolveBeatorajaSelectBarOps`, `resolveBeatorajaSelectNumber`, `resolveBeatorajaSelectText`, `resolveBeatorajaSelectRefValue`, `resolveBeatorajaSelectSliderValue`                                                                                                                                                                                                                                                   |
| Decide | The `LibraryChart` about to be played, the play's loading progress            | `resolveBeatorajaDecideOps`, `resolveBeatorajaDecideNumber`, `resolveBeatorajaDecideGraphValue`                                                                                                                                                                                                                                                                                                                       |
| Course | A `LibraryCourse` (a bar) or a `CourseView` (a running course)                | `resolveBeatorajaCourseBarOps`, `resolveBeatorajaCourseStageOps`, `resolveBeatorajaCourseText`                                                                                                                                                                                                                                                                                                                        |
| Sounds | The theme's file map                                                          | `discoverBeatorajaSystemSoundPaths`, `discoverBeatorajaSelectBGMPath`, `pickBeatorajaThemeBGMPaths`                                                                                                                                                                                                                                                                                                                   |

The screens share their tables, as beatoraja's `IntegerPropertyFactory` answers one id in one way:

- The score table (`resolveBeatorajaScoreNumber`): the score and its rates, the combo, the judgment counts, their
  percentages and their early / late split, the gauge and the chart TOTAL.
- The comparison table (`comparison.ts`): the best record (150, 152, 170, 172, 183 / 184), the target (108, 121-123, 128,
  135 / 136, 151, 153, 157 / 158, 271) and the points to the next rank (154), with the ops 320-327, 335 / 1335 and
  352-354 and the bar types 110-115. During a play the record and the target count by their share of the notes judged so
  far, and the target by its ghost when it has one. A course result always has a target, as in beatoraja: the player's
  target over the notes of the whole course, or NO DATA with a score of 0 for a ranking's or a rival's.
- The chart's numbers (its BPMs, `#PLAYLEVEL`, `#TOTAL`, note kinds, densities and length), the play options (10, 12, 310-313), the
  clock, the frame rate and the volumes. A chart without a readable `#PLAYLEVEL` is level 0 on every screen.

An id a screen has no value for hides its number, as `Integer.MIN_VALUE` does in beatoraja, instead of reading 0:

- **Play** adds the lane covers, the white and green numbers, the BPM at the playhead, the offset of each judge plate
  (525-527) and the time. As in beatoraja, the lane cover and LIFT numbers (14 / 314) are the heights the player set, on or
  off. Only the current white and green numbers (312 / 313) follow the `#SCROLL` and `#SPEED` in effect, after the play's
  scroll modifier, and they read 0 while `#SCROLL` is zero or negative; the variants (1312-1327) use neither
  ([§2.10](./format-compat-bms.md#210-scroll-and-speed)). 312 / 313 leave the lane cover out while it is off, but the "lane
  cover on" variants (1312 / 1313 and every fourth id after each) always take off the cover the player set. While the drawn
  covers slide to a new setting, which they do not in beatoraja, 312 / 313 are the only numbers that follow the slide.
- **Result** adds the record before the play and the difference from it (173, 175, 176, 178, 371), the average duration
  (372 / 373) and the mean and deviation of the timings (374-377).
- **Select** reads the focused bar: a chart's own numbers and its best record, a folder's charts and lamps (300,
  320-330), and the player's options on any bar. A bar never played reads 0 on the score (100, 72), the judgment counts, the
  best-score numbers (150, 152, 154, 170, 172, 183 / 184) and the play time (161 / 162), and hides the EX score, its
  rates, the max combo and the BP. The level bars (103,
  105-109) are full at level 9 on 5 and 10 keys, 12 on 7 and 14, 50 on 9, and 10 on 24 and 48, as in beatoraja 0.9.0's
  `getLevelRate`. A course bar's title is on the title texts (10, 12).
- **Decide** reads the chart, the options and the loading progress (165), and the score numbers as for a bar never played. A course stage also
  lights the course's op (290) and the stage's (280-283, and 289 for the last one), and texts 150-159 name the stages.
  The title texts (10, 12) are then the course's name, while the subtitle, the genre and the artist (11, 13-16) stay the
  stage's, as beatoraja's `MusicDecide` shows them. An LR2 skin shows the course's name alone.

On the select and decide screens the main BPM (92) is the one the play shows, the BPM the most judged notes sit at
(`resolveChartMainBPM` in `@be-music/chart-model`), which the caller passes in (`mainBPM`); without it they read the header
BPM.

### Timers as data

A change of the play returns the timers it starts and stops (`BeatorajaTimerChanges`): `start` restarts each timer
now, `startOnce` starts each unless it already started during the play (the failure, each side's end of notes, the full
combo), and `stop` turns each off so what is gated on it hides. The full gauge (44) starts each time the gauge fills up
and stops when it drops. The caller stamps them on its own clock
and keeps the once-only set; the beatoraja play view's bridge (`BeatorajaPlayBridge`) does this.

- A long note's hold timer (70-79, 80-89) runs from its head until the note is over, through a release within the
  ruleset's margin, and an HCN's while it gains (`JudgeManager`).
- The rhythm timer (140) counts from the last bar line, 1000 ms to a beat, and goes on through a STOP
  (`advanceBeatorajaRhythm`, beatoraja's `RhythmTimerProcessor`).
- Timer 141 never starts. beatoraja runs it only in its chart preview, while the chart loads and START or SELECT is held
  (`BMSPlayer`), and Be-Music has no such preview. ModernChic shows "Pattern Preview..." on the lanes while it runs.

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

beatoraja 0.9 also gives each plate's keys and scratch a readout of their own [V], which a skin may draw apart: the timing
numbers 528-530 (keys) and 531-533 (scratch) for plates 1 to 3, the timers 240-242 and 243-245, and the FAST / SLOW ops
from 1244 on. They follow the table above, for the latest judgment on that part of the plate, and a number shows nothing
until its part is judged. A seek clears them.

### Judgment image on the judge plate

A `judge[]` entry has an image per judgment, in the order PERFECT, GREAT, GOOD, BAD, POOR, MISS. A
seventh one, in `images` or `numbers`, stands in for PERFECT's while the gauge is full. Each plate draws the one
of its own latest judgment [V]
([`SkinJudge`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/SkinJudge.java#L98-L113)):

- A missed POOR draws the fifth image (POOR) and an empty POOR the sixth (MISS). A skin without the sixth draws nothing.
- `expandBeatorajaJudgeDestinations` gates the images on the plate's judgment ops (241-246, 261-266, 361-366). `prop.lua`
  names only the PERFECT, GREAT and GOOD of POPN 9 KEY's third plate (361-363); its BAD, POOR and MISS are beatoraja's
  `OPTION_3P_BAD`, `OPTION_3P_POOR` and `OPTION_3P_MISS` (364-366).

### Behaviour notes

- Ops 230-240 are the 1P gauge's tenth (240 a full gauge) and 1240 is lit while the gauge would clear (above 0 and at
  its border or more), as beatoraja's `GaugeDrawCondition` / `Gauge.isQualified` and LR2 read them (#430).
- Number 101 (`SCORE2`) is the EX score, as beatoraja's `createScoreProperty` and LR2's 101 read it; 100 (`POINT`) is the
  displayed score (#430).
- The rates are beatoraja's `ScoreDataProperty`: 102 / 103 the EX score over the notes judged so far during a play, 115 /
  116 over every note; a result reads both over every note. Each is truncated to hundredths.
- A play has no score until its first judgment, an empty POOR included: beatoraja's `BMSPlayer.update` hands the score to
  `ScoreDataProperty` on a judgment alone. Until then the EX score (71, 101, 171), its rates (102, 103, 115, 116, 155, 156) and the judgments' shares (80-89) draw nothing, 72 reads 0, the score bars (110, 111) are empty, and no rank op
  holds.
- The judge graphs (`judgegraph[]` types 1 and 2) move a note to its judgment when the judgment takes the note. An empty
  POOR takes none, so it leaves the graphs as they were, in a play and in the graphs a seek rebuilds. beatoraja's
  `SkinNoteDistributionGraph` reads each note's state, which `JudgeManager.updateMicro` sets only for a judgment that
  `JudgeProperty.judgeVanish` marks.
- Number 420 reads the engine's `emptyPoor` count (beatoraja MISS); 426 reads POOR + MISS and 427 reads BAD + POOR + MISS. Results use `judgedPoor` when LR2's displayed POOR already includes empty POORs. A mine hit that LR2 counts as a POOR is in 426 and 427 but judges no note, so the combo breaks (425) and the notes judged leave it out. The engine publishes how far off an empty POOR was with the judgment alone, not in the counts, so all of them count as early (421) and 421 + 422 stays 420.
- Every judgment that is not late counts as early (410-419 and the like), as in beatoraja, so one at 0 ms and an
  autoplayed note do too. LR2's FAST and SLOW leave them out. A missed note is late, the end of a charge note included.
- A course result adds up the early and late judgments of its stages. When a stage has none kept, it leaves these numbers
  out, and 423 / 424 read the run's FAST and SLOW.
- A course result shows the song of the stage last played under the course's name (10 / 12): its subtitle, genre and
  artist (11, 13-16), level, difficulty, BPM, note counts by kind and images. beatoraja's `CourseResult` reads the song
  data that stage left. The number of notes (74 / 106) is the whole course's. An LR2 skin and the Be-Music Skin show the
  stages reached as the subtitle, and the first stage's song.
- A course result reads the average duration (372 / 373) and the timing's mean and deviation (374-377) over every stage,
  and compares the run with the target of the player's options over the whole course, as beatoraja 0.9.0's `CourseResult`
  does. A stage the run never reached adds no duration, but its notes count. A ranking or rival target has no score on a
  course, so the run is compared with NO DATA, a score of 0.
- Timer 352, for a score past the target's, stays off in a play without a target, as in beatoraja 0.9.0.
- The hit error meter and the timing distribution take the timing of presses alone (`JudgeManager.updateMicro`), so a
  missed note leaves them as they were.
- A result reads its max combo as the combo (104) too.
- The gauge (107, 407) is the gauge's own value, cut to a whole number, on a play and on its result: a 9 KEY gauge that
  runs to 120 reads 114 where the percentage would be 95.
- On a result, numbers 71, 75 and 76 (and their copies 171, 174 and 177) are the finished run's EX score, max combo and
  BP, as beatoraja's `createScoreProperty`, `createMaxComboProperty` and `createMissCountProperty` read
  `AbstractResult.getNewScore()`; on LR2 they are the best record's. The BP is `ScoreData.getMinbp()`: BAD, POOR and
  empty POOR (beatoraja's MISS), plus the notes a run that ended early never judged (`BMSPlayer.createScoreData`). It is
  the BP the run's best record keeps, and a course result's also counts the stages the run never reached
  (`courseRun.missCount`). A play reads its running EX score on 71 and its max combo on 75, and draws nothing on 76. The
  select screen reads the best record's on all of them.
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
  same way. A chart without notes rates the run 100 % and the record 0 %: it lights 335 and 327, and no rank of
  the run's own.
- On a play and a result, 72 is the highest EX score (the notes × 2) and 155 / 156 the rate over every note, as 115 / 116.
  154 is the EX score left to the next rank on 27ths, or to the highest EX score from AAA on
  (`beatorajaNextRankDistance`), as `ScoreDataProperty.getNextRank`: the rate over every note picks the rank, and the
  distance is taken over the notes judged so far. beatoraja reckons it in `float`, and Be-Music rounds as it does, so a
  few distances are 1 more than the exact one.
- During a play, the 1P rank ops (200-207) and their "now" copies (340-347) rank the EX score over the notes judged so
  far, as beatoraja's `createNowRank` reads `ScoreDataProperty.nowrate`. None holds before the first judgment, an empty
  POOR before the first note lights AAA (0 of 0 notes is 100 %), and a chart without notes lights none (#430).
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
  (#430).
- Op 400 (CONSTANT) is lit on every screen from select to the results, as in beatoraja 0.9.0, while the player has
  [Visual CONSTANT](./play-options.md#visual-constant) on (`resolveBeatorajaConstantOps`). As beatoraja's
  `BooleanPropertyFactory` reads the player's play config, it stays lit in a course whose `NO_SPEED` constraint stops
  CONSTANT drawing (#776).
- A play with LR2 SILENT [automatic judge timing](./play-options.md#judge-timing-and-automatic-adjustment) draws no
  `judge[]` display, judgment words or combo digits, as the built-in and LR2 play screens draw none
  (`resolveBeatorajaJudgeDisplayOps`). beatoraja has no SILENT; LR2 hides NOWJUDGE / NOWCOMBO there (#917).
  The player's `judgeDisplay: 'OFF'` and a chart's `#OPTION 774:CRAZY_HIDJUDGE` hide it the same way.
- Blend code 2 adds, and so does 3: beatoraja sets a subtraction for it but restores the addition before it draws
  (`Skin.java` `preDraw` [V]). Codes 4 and 9 blend with beatoraja's factors (`Skin.java` L663-L664 [V]): code 4 multiplies
  the destination by the source colour and code 9 writes `src × (1 − dst)`, which is not an absolute difference (0.25 at
  src = dst = 0.5). An opaque texel's colour matches beatoraja exactly on WebGL and WebGPU. beatoraja blends straight
  colour into a window whose alpha is never shown, while Be-Music blends premultiplied colour into a transparent canvas, so
  two things are adapted: a transparent texel leaves the destination as it was (beatoraja blends in whatever colour it
  stores, which premultiplied colour no longer has), a translucent one lands between the two, and both codes write
  coverage as the normal blend does instead of beatoraja's alpha, which would punch a hole through the canvas. See
  `skin/beatoraja/blend.ts` and its tests for the equations (#1194).
- The gauge-rise timers (42 / 43) start on every PERFECT or GREAT, for the skins that draw on them. beatoraja 0.9 defines
  them but never starts them.

### bmz-player's ids

[bmz-player](https://github.com/hyrorre/bmz-player) adds ids of its own to beatoraja's. A beatoraja skin, and an LR2 skin
[written for beatoraja](./lr2-skin.md#skins-written-for-beatoraja), may use those of the decide, play and result screens
below. None of them changes what an id of beatoraja's means, and an op a beatoraja skin gives to one of its own options stays
the skin's. On the result screen only a beatoraja skin reads START and SELECT. The behaviour follows bmz-player's `docs/skin.md` at `4ba148f1e3f20763555fbc5225c1d9e6dc559068` (`bmz-ids.ts`,
`scene/bmz*.ts`).

| Ids                                                   | Screens      | What they read                                                                                                         |
| ----------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1900-1902, 1916-1918                                  | all three    | The hi-speed: floating or not, the green number, NORMAL or CLASSIC, the level of NORMAL                                |
| 1903-1915, 20500, 20501                               | all three    | The key mode the play is judged on; 1904 counts the lanes with the scratches                                           |
| 19180-19188, 20502, 20503                             | all three    | The key mode of the chart before BATTLE or 7 TO 9                                                                      |
| 1920, 1921, 1928; timers 19000, 19001, 19008, 19009   | play, result | START (E1) and SELECT (E2)                                                                                             |
| 1970                                                  | all three    | The session mode the play was started in: 0 NORMAL, 1 PRACTICE, 2 AUTOPLAY, 3 AUTOPLAY BATTLE                          |
| 1971-1985                                             | play, result | The current, the next and the nearest grade, and the EX score from their borders                                       |
| 1986                                                  | all three    | The player had no record on the chart before this play                                                                 |
| 1987, 1988-1991                                       | all three    | The judge ruleset: beatoraja, DX or LR2                                                                                |
| Timers 19010-19015; 19020-19055                       | play         | The last judgment of the scratch and of the keys of each judge plate: PERFECT, FAST, SLOW and the timing               |
| 19170                                                 | play         | The direction of the last 1P judgment: 0 neither, 1 FAST, 2 SLOW                                                       |
| 19060-19067; timers 19068, 19069                      | play         | The next change of BPM × `#SCROLL`                                                                                     |
| Timer 19075                                           | play         | The result is settled: every note is judged and no late window is open                                                 |
| 19100, 19110-19149                                    | result       | A course's stages: EX score, gauge, BP and rate                                                                        |
| 19150-19159                                           | all three    | The long-note policy, AUTO with its default or FORCE                                                                   |
| 19190-19196                                           | all three    | The kinds of long note in the chart as written                                                                         |
| Texts 20100, 20103; 20101, 20104; timers 20102, 20105 | play         | The chart's text (`#TEXTxx` on channel 99) and its miss text (`#TEXT00`)                                               |
| Texts 20400, 20401-20410; 20411                       | all three    | The difficulty tables that list the chart (`★11 sl7`): all of them, the first ten one by one, and whether there is one |

- **Values**: a number without a value hides, an image index without one hides too, and a text is empty. In Lua,
  `event_index()` reads 0 for one of these ids where beatoraja's own read `Integer.MIN_VALUE`.
- **The chart's text**: once a skin has read text 20100 or 20103, Be-Music no longer draws the text itself, until the skin
  is loaded again. The text is empty during READY and before the chart's first text event.
- **The BPM change**: op 19064 and timer 19068 need the skin's declaration, `"bmzBpmChangePreview": { "leadMs": 2000 }`
  (2000 by default, 0 to 10000). A STOP counts as a BPM of 0. The time left is real time, while the chart's text runs on
  chart time. REMOVE leaves no change to announce, and nothing past a negative-BPM reversal is announced.
- **The settled result**: neither a play that failed nor one the player leaves starts timer 19075.
- **The session mode**: a replay played back reads NORMAL. A course reads AUTOPLAY in AUTO PLAY and NORMAL otherwise. No
  result reads PRACTICE, since a PRACTICE play never reaches one.
- **The difficulty tables**: the labels follow the order of the player's tables, then that of each table's song list, and
  keep the level as the table writes it. A table lists a chart by its SHA-256, or by its MD5 where one of the two has no
  SHA-256. A course's decide screen, a stage's result and a course's result name no table, while the play of a stage names
  those of its chart; a NONSTOP play, one chart made of several, names none.
- **Reading the tables**: the LR2 and beatoraja select screens open no table's folder, so Be-Music Play reads the song
  lists in the background while a beatoraja theme, or an LR2 decide, play or result skin written for beatoraja, is in use
  (`services/table-levels.ts` in `app-play`). It keeps each for a day, as it keeps the tables. The texts are empty until a
  list is read.

Where bmz-player and Be-Music differ:

- a multiplier that is neither NORMAL nor CLASSIC HI-SPEED reads as CLASSIC;
- the target of a floating hi-speed is on the scale of beatoraja's green number;
- 1989 (LR2oraja) never lights, since Be-Music has no such ruleset, and a ruleset bmz-player lacks lights none of the four;
- the setting for the direction of the grade difference (1971-1973) is fixed at the next grade;
- AUTOPLAY BATTLE, a mode to choose in bmz-player, is AUTO PLAY under a two-player BATTLE, and G-BATTLE (4) never shows,
  since a ghost is no session mode here;
- bmz-player lists the tables of the player's IR account after the others, and Be-Music has no such tables.

Not implemented on these screens, for want of the feature or the data: the inputs E3 and E4 (1922-1927, timers
19002-19007), the ops of the 7 to 6 and 7 to 8 KEY conversions (19189 and 19197), the arrangement of the best score
(19200-19203), the system message (20300 and 20301), the result's rule texts (1014 and 1015), the extended arrangement
indices (344 and 345) and the result's choice between the whole ranking and the rivals (1964-1969). Lua's
`main_state.difficulty_tables()` is missing too. The ids of bmz-player's select screen are not implemented either.

### Known gaps

Be-Music does not have the data, so the ids read nothing:

- the clear counts of the ranking by lamp (202-219, 222-225 and 230-240), except FULL COMBO, the players of its list (380-399,
  texts 120-129) and a rival's judgment counts (280-289), which the Scoreboard's summary does not carry;
- the texts 1001-1003 of a play that did not start from a difficulty table's level folder. Only the built-in select
  screen lists those folders;
- the date of the last play (243-249) on the decide, play and result screens.

A record from before Be-Music kept judgment counts hides them (80-89, 110-114 and 410-427 on the select screen) until a
better EX score is set, and its earlier plays count as neither cleared nor failed (78 / 79).

Not implemented, for want of the feature or the screen:

- the equalizer and the effects: numbers 50-56 and 60-65 read 0, images 20-29 stay off, and buttons 20-29 and sliders 10-16
  and 20-25 do nothing;
- the practice menu inside the play (op 1080, slider 27), since Be-Music sets PRACTICE in a dialog before the play;
- the skin select and key-config screens (slider 7, ops 401, 402 and 3100-3116) and the ranking's own page (slider 8
  shows the place and takes no drag);
- the trophy ops of a course's score (118, 119, 121, 125-131 and 1128-1131);
- the buttons 73, 79, 80, 82, 88, 211-213, 289, 290, 342, 344 and 345, and the images 61-63, 80, 82 and 342, which read 0;
- game controllers in Lua, and a tap that does not move the pointer Lua reads.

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
and `beatorajaSortIndex` an option's place); its buttons come back to the select session as intents. The MODE button and
the keyboard step in the order of beatoraja's `ModeFilter`: ALL, 7, 14, 9, 5, 10, 24 and 24 DOUBLE
(`BEATORAJA_KEYS_FILTER_CYCLE`). The option buttons
step the play options as beatoraja's select screen does (`resolveBeatorajaOptionButton`): LNMODE (308) the LN MODE,
`optiondp` (54) OFF / FLIP / BATTLE / BATTLE AS, and 75, 78, 340, 341, 350-353, 360 and 361 the display-timing
auto-adjust, gauge auto shift, judgment algorithm, bottom shiftable gauge, EXTRA NOTE depth, mine, scroll and long-note
modes and 7 TO 9. The gauges (40 / 41), HIDDEN / SUDDEN (50 / 51), HS-FIX (55), BATTLE (56), BGA (72), the lane cover, LIFT
and HIDDEN+ (330-332), the guide SE (343), KEY MODE CONVERT (355), its AUTO scratch (356) and CONSTANT (400) step theirs
too. RANDOM 1P / 2P (42 / 43) step Random 1P / Random 2P through beatoraja 0.8.9's ten slots in its
order: `Random.OPTION_GENERAL` (OFF, MIRROR, RANDOM, R-RANDOM, S-RANDOM, SPIRAL, H-RANDOM, ALL-SCR, RANDOM-EX,
S-RANDOM-EX) unless the focused chart is PMS, else `Random.OPTION_PMS` (OFF, MIRROR, RANDOM, R-RANDOM, S-RANDOM, SPIRAL,
H-RANDOM, CONVERGE, RANDOM_PLAYABLE, S_RANDOM_PLAYABLE). A choice from the other list steps on from its slot, and one
beatoraja does not offer (SCATTER, …) reads as slot 0. The label images read the same options, the RANDOM labels showing
the slot (`resolveBeatorajaPlayOptionIndex`). PLAY and PRACTICE (315)
start in the regular and the practice mode. The LNMODE image shows the player's LN MODE on the select
screen. On the later screens it shows the mode the chart names itself, or the player's for a chart that names none, as
beatoraja's does.
The play view draws through `BeatorajaPlayBridge`: the play's state is the play session's `PlayState`, and the bridge
applies the ops and timers the mapping resolves for each frame, judgment and lane action
([player-browser.md](./player-browser-scenes.md#the-play-screen)).

A skin reads and sets the player's own settings, and what it sets shows in the Options dialog and is remembered:

- **Volumes** (numbers 57-59, sliders 17-19, `main_state.volume_*` and `set_volume_*`) are Master, Key sound and BGM, on
  every screen and in whole percent. Mute is Be-Music's own switch: a skin reads and sets the level beneath it.
- **Sliders** with `changeable` follow a press and every move while it is held, over a track as wide as the slider that
  runs along `range` from the rect's own edge, as `SkinSlider` has it. The volumes take a drag on every screen and the song
  list (type 1) on the select screen. The others show their value only, most of them in beatoraja too.
- **Replay slots** (images and buttons 321-324, select) show and step each slot's save rule, back with Shift or on the
  button's other half. An LR2 rule draws the image of the nearest beatoraja one.
- **Button 13** opens the Options dialog on the lanes' keys, and button 14 the skin's own options.
- **Ops 60-62** say whether the play may better the record's score. Select, decide and play go by the options picked, and
  the result by the recorded replay. PRACTICE and a play that seeked never save.

The Scoreboard answers for beatoraja's internet ranking while the player is signed in: numbers 179, 180, 182, 200, 220,
226-229, 241 and 242, slider 8, timers 172-174, ops 50, 51, 603, 604, 606 and 608, and texts 1020 (its name) and 1021 (the
player's name on it). The rival is the one whose folder is open, or the one with the best EX score on the chart: its score
and what compares with it, its lamp (371, `songlist.rivallamp`), text 1 and ops 624 and 625. Signed out, the ranking reads
as offline.

The browser gameplay path mounts every chart variant the parser discovers — `5`, `7`, `9`, `10`, `14`, `24`,
`24d`, and `fp`. The keyboard modes address their lanes through the `1000`-block timer bases upstream's `play24main.lua` uses
(`bomb_1p_key10 = 1010`, …), which `runtime-ids.ts` already exposes.

### Drawing

`BeatorajaPlaySkinView` draws the skin as `Skin` and its objects do:

- **Order**: every `destination[]` entry in the order of the skin, a `judge`, `note` or `bga` one in the place of its id. A
  `judge` stands for its words and combo digits, and a skin with several `bga` entries shows the BGA in each.
- **Visibility**: a destination shows while its timer runs and its conditions hold: its op-codes and its `draw`, as
  `JSONSkinLoader.setDestination` adds the one to the other. Before 0.8.9 a `draw` replaced the op-codes. One whose `loop` is past its last keyframe goes back to the first one.
- **Place**: `stretch`, `center`, `angle`, `acc` and the offsets it lists; a negative width or height mirrors an image, and
  makes a bar or a distribution graph run the other way.
- **Offsets**: a play skin has four the player may set besides its own (`normalizeBeatorajaSkinCustomOffsets`): "All
  offset(%)" (10) moves and scales the whole skin from its bottom left, and "Notes offset" (30), "Judge offset" (32) and
  "Judge Detail offset" (33) apply to what lists them. The offsets a skin declares apply on every screen.
- **Notes**: as tall as `note.size` or the lane's image, stepped by the image's timer and cycle, growing with the beat
  (`note.expansionrate`). A hell charge note shows the body of what it does to the gauge. With `note.dst2`, a note missed or judged BAD
  falls below the judgement line.
- **Judge**: a word's `shift` moves it left by half the combo digits; the digits sit at their own place from the word and
  stay beside it while it moves. The lanes are spread over the judge plates the skin has (`lane * plates / lanes`), so a
  skin with one plate shows every judgment there, in 9 KEY and double play too.
- **Texts**: the top of the capitals goes on the destination's top, as libGDX has it. A TTF or `.fnt` text draws its
  shadow (`shadowOffsetX` / `shadowOffsetY`) in half its colour. A distance-field font also draws its outline and a
  smoothed shadow with beatoraja's shader; other fonts have no outline, as in beatoraja. A letter the font lacks comes
  from its `fallback` fonts, then from the browser. A text whose Lua function returns nil prints "nil", and one whose
  function fails is empty.
- **Digits**: the number of cells alone tells how a `value` or `floatvalue` is laid out, counted row by row: frames of 24,
  10 or 11 for a `value`, and of 26, 24, 22, 12 or 11 for a `floatvalue`. A `value` without `digit` shows nothing.
- **Bar lines and BGA**: a `note.group` line and a `bga` go through the same steps as any other destination, with its
  keyframes, timer, conditions, Lua, blend and offsets. A bar line's image animates too. The keyframes of a bar line, a
  BPM line and a stop line run from the start of the play (before it, of the scene), moved by the judge timing. Such a
  line shows while its beat is in the lane as LIFT leaves it, and LIFT moves the line itself only by `offset` 3.
- **BGA**: a `bga` destination without a `stretch` takes the player's BGA size. EXTEND fits the picture inside and keeps
  its aspect ratio, as beatoraja's default does, and NORMAL does the same but never enlarges it. What it leaves of the destination shows
  the skin. A chart with `#BGAOVERFLOW` keeps the whole destination.
- **Gauge**: the cells keep their number when the gauge changes during a play. A play whose mode an option changed (7 TO 9,
  BATTLE) deals them again so that a cell ends on every border of that mode (`resolveBeatorajaGaugeParts`): 50 cells become
  96 on 7 TO 9 with beatoraja's rules.
- **Graphs**: the BPM, note, judge, gauge and timing graphs are laid out in beatoraja's own pixels and stretched over the
  destination. The note and judge graphs run over whole seconds to the end of the chart, the note graph a second longer.
  The BPM graph ends a second after the chart and plots the BPM times `#SCROLL`, a stop at 0.
- **Movies**: a `source[]` that is a video plays in a loop from the start of the screen, without sound, and an image cut
  from it shows the whole picture. A theme loads without reading its videos; each is read once a skin names it. What the
  browser cannot play is converted first, as a BGA is.
- **Song list**: `songlist` as `BarRenderer` draws it. Each slot's bar takes the image of its `imageset` for what it holds (a
  song, a folder, a table, a course, a missing chart), and the title, level, lamp, trophy, labels (LN, CN, HCN, RANDOM,
  mines) and folder graph sit on it, counted from its bottom-left corner, one kind after another over all the bars. The
  bars glide to the next slot after the cursor, always on whole pixels. A chart the library took in within the last 24
  hours, and a folder that holds one, takes the titles 1, 3 and 5 of `songlist.text`. `resolveBeatorajaBar*` hold the
  rules, and `view/beatoraja/select/bars.ts` draws them.
- **Clicks on the list**: a click on a bar in `songlist.clickable` opens the folder or starts the chart, and any other
  mouse button closes the folder. The wheel moves the cursor a bar a notch. While an option panel is open the list takes
  neither.
- **Pointer**: a destination with a `mouseRect` shows while the pointer is over it, on every screen. Until the pointer first
  moves it counts as off the canvas.
- **Select screen**: a Lua select skin is loaded again on every return to the screen, as beatoraja loads it, since its
  functions keep state. A JSON one is taken again as it is.
- **Load-time state**: a decide or result skin that reads the play as it is loaded (Lua, and `main_state` in it) gets the
  play it is about to show (`createBeatorajaDecideLoadState`, `createBeatorajaResultLoadState`). On the decide screen the
  play reads as still loading.

What it draws differently from beatoraja:

- beatoraja's third BGA size, FULL, which stretches the picture over the destination, has no Be-Music value.
- The transparent parts of a base or POOR picture (an alpha channel, an `#EXBMP` colour key) show black, as on every other
  skin of Be-Music; in beatoraja, which does not read `#EXBMP`, the skin shows through an alpha channel. A `bga`
  destination that is see-through itself, or blends, shows the skin there too.
- Letters taken from the browser inside a `type` 0 `.fnt` text get no outline, and `.fnt` pages have no mipmaps, so a font
  drawn far below its size is a little rougher.
- A judge's digits without a judge word are drawn; beatoraja draws nothing.
- The BPM graph starts at the chart's own time 0; beatoraja first puts up to a second in front of a chart whose first note
  comes sooner.
- On a course's result, or one without a replay, the gauge keeps the number of cells its skin sets in a mode an option changed.
- A click starts the chart of the bar clicked, where beatoraja plays the focused one, and the cursor glides to it. By touch or
  pen the first tap moves the cursor and a tap on the bar under it opens it, so that a stray tap starts no play.
- The rival of the list is chosen per chart; beatoraja picks one for the whole list.
- A select skin without a `songlist` lists the titles in a plain grid, so that it can be used at all.
- The lamps and graphs of the folders on the list are counted over a few frames, 2,000 charts in each.
- Number 100 of a record is Be-Music's displayed score, where beatoraja works out points of its own.

## Compatibility boundary

The parser is intentionally permissive:

- Unknown skin types are surfaced as `'other'` and don't trigger an error.
- JSON trailing commas (`,]`/`,}`) are stripped before parsing.
- Lua tables that mix integer and string keys are returned as records (string-keyed objects); the array-vs-record
  decision uses the strict "all keys are 1..N integers and `#t == N`" rule. Where beatoraja
  reads a list, `loadBeatorajaSkin()` then turns the values of such a record into one.
- Conditional groups (`if`/`value(s)`) without `value` or `values` are dropped silently (they're no-ops in the
  reference theme).

The package does not run beatoraja's own `SkinObject` registry — it just exposes the raw skin tree and the
helpers a renderer needs to build PixiJS scenes on top.
