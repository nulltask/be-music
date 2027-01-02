[Japanese version](./scene-model.ja.md)

# Scene models

`@be-music/player-scene-model` holds what every screen of the player shows and how it behaves, independent of the skin family
that draws it ([ADR 0002](./adr/0002-scene-model-package.md)). The built-in, LR2 and beatoraja families used to keep
two browse models, two sets of play-state bookkeeping and two result shapes, and their drift caused most of the bugs
the course work found ([ADR 0001](./adr/0001-skin-families-only-draw.md)). The models here are the one implementation
each screen's session works on; the families only draw them.

```mermaid
flowchart TD
  player["@be-music/player-engine<br/>ruleset · course · records · engine"]
  model["@be-music/player-scene-model<br/>library · browse · play options<br/>play state · play result · course view · sounds"]
  skins["player-skin-sdk · skin-lr2 · skin-beatoraja<br/>map the models to each skin's vocabulary"]
  sessions["@be-music/player-browser<br/>scene sessions · family views"]

  player --> model
  model --> skins
  model --> sessions
  skins --> sessions
```

The package is runtime-neutral: it imports no renderer, reads no DOM or Node global and no clock, and draws no random
number. Time and randomness come in as inputs. `pnpm run check` keeps Node built-ins and DOM / Node globals out with the
runtime-neutral lint rules, and clocks, timers and `Math.random` with the deterministic judge's, and a test checks that
it builds on `@be-music/chart-model`, `@be-music/chart-parser/core`, `@be-music/chart-source`, `@be-music/player-engine`
and `@be-music/shared-utils` (`core`, `hash`) only.

The models are derived from what the scenes did before them. Where the built-in / LR2 scenes and the beatoraja
scenes differed, the model picks one behaviour, following the compatibility policy: what LR2 does, and beatoraja's
behaviour for what LR2 does not have. The behaviour choices of the [browse model](#behaviour-choices) and the [play
state](#behaviour-choices-1) list each one.

## Library

The library is what a select screen browses: its charts (`LibraryChart`), the folder bars they are grouped in
(`LibraryFolder`), the course folders and their courses (`LibraryCourse`, `LibraryCourseStage`), and one bar of the
list (`LibraryEntry`). A `Library` is the charts plus the course folders; the browser player's chart collection is one.

- **Root folders.** `groupChartsByFolder` groups the charts by the first segment of their directory (their source label
  when they have none), folders in Japanese-aware label order, each folder's charts in their source order.
  `libraryRootFolders` lists those folders, then the course folders, and keeps the result per chart list. A library
  with `rootFolders` lists those instead, in their own order whatever the sort.
- **Categories.** The built-in select screen lists the library by category (`buildLibraryCategories`), while the LR2
  and beatoraja screens keep their own folders. Library excludes charts only tried, such as a Registry release opened by link.
  It lists All tracks first, then By title, By artist, By genre and By BPM. Titles group by digit (0–9), Latin initial
  (A–Z), kana row or Other. Artist and genre use the chart's labels with surrounding whitespace removed.
  Initial BPMs below 100 share a folder, followed by bands of 20 starting at 100. Missing values go under Unknown.
  Favorites lists the charts marked and every chart of the music marked
  (`chartMusicKey`: the catalog's track, else the chart's directory, never its title); Recent lists the charts played or
  opened lately, the charts added lately and the courses played lately; Level groups the library by `#PLAYLEVEL` as
  written (`levelFolders`) and Records by best clear lamp (`recordFolders`), then by package. Records includes recent trials with a lamp. NO PLAY covers the library alone. Challenges lists the host's Overtaken folder, where a rival passed the player
  (`LibraryCategorySources.overtaken`), then Almost there. That one lists the library's charts whose best is just short of a goal, the
  nearest first whatever the sort (`nearGoalFolder`): the next DJ rank, within 1% of the highest EX score, or else a
  FULL COMBO, on a cleared chart with at most 3 BP. Each chart's bar says which goal and what is missing
  (`LibraryFolder.chartNotes`, a chart entry's `note`), and a list with none says so (`emptyLabel`). A best record keeps
  no final gauge, so how near a play came to another clear lamp is unknown; the host adds what it knows of that after
  these charts (`LibraryCategorySources.near`). Last comes the host's folder of the library's charts nobody achieved
  (`LibraryCategorySources.unachieved`). The limits are Be-Music's own. Rivals, Difficulty tables and Courses
  list the host's folders as given (`LibraryCategorySources`), and so does Added from, which holds the Packages, the Creators,
  and the Folders and servers. The root lists Be-Music Registry, Library, Favorites, Recent, Challenges, Rivals, Level,
  Difficulty tables, Courses, Records and Added from in that order, each only when it lists something, Library always.
  Be-Music Registry lists its newest releases, those of their charts without a record (Not played yet), the host's views
  of them, the public Packages and the events. The web player's views (`services/registry-views.ts`) are the day's
  picks, Most played, and the releases by level, genre, BPM, artist, creator, title, year made and year of publication;
  those by title, artist, genre and BPM are grouped as Library is (`chartGroupFolders`). Such a view is read whole while it is open (`LibraryFolder.readWhole`), not only as the cursor nears its end.
- **Availability.** A chart's `availability` says whether one that is not a file at hand can be played: `online`, a chart
  of the library read from a server as it is played; `trial`, a Registry chart tried; `candidates`, a difficulty
  table's chart several Registry releases deliver; `looking`, one the Registry is being asked for; `unresolved`, one
  found nowhere; `unavailable`, one out of reach, for its `unavailableReason`; `unsupported`, one that needs what the
  player lacks. A chart at hand has none. `canStartChart` is `true` for a chart at hand, an `online` one and a `trial`;
  deciding any other chart has no outro, and `startSystemSound` plays the cancel cue for it, or none for `candidates`,
  whose releases the host shows.
- **Key mode.** `resolveLibraryChartPlayVariant` is the chart's play variant (the lane-mode rule of `@be-music/chart-model`,
  cached per chart; a library loader seeds it with `seedLibraryChartPlayVariant`). `resolveLibraryChartKeyMode` is the
  key mode a key-mode filter lists it under: the one a bmson `mode_hint` names, else the play variant.
- **Entry key.** `libraryEntryKey` names a bar across library rebuilds: a chart by id, a folder by label, a course by id
  (the glossary's focus key).

The entries follow the glossary's chart wording: a chart bar is `{ kind: 'chart', chart }`, a folder lists its
`charts`, a course stage names the local `chart` it resolved to, and a `Library` holds `charts`. They used to keep the
browser player's `song`, `songs` and `'song'` names. `@be-music/player-skin-sdk` re-exports the types under these names; its
`Browser*` aliases are removed (`BrowserSongEntry` was `LibraryChart`, `BrowserFolderNode` `LibraryFolder`,
`BrowserCourseEntry` `LibraryCourse`, `BrowserCourseStage` `LibraryCourseStage`, `BrowserBrowseEntry` `LibraryEntry`
and `BrowserSongSourceKind` `ChartSourceKind`).

## Browse

The browse state (`BrowseState`) is where the player is in the library and how the list is shaped: the open folders,
the cursor at each depth, the search text, the list options (sort, key-mode filter, difficulty filter) and the
favourites. It is immutable. A command changes it through `reduceBrowse`, which returns the new state and an event
saying what happened, for the screen's sounds and animations; the list shown is derived from the state.

```mermaid
flowchart LR
  intent["intent<br/>move · jump · random · open · close<br/>search · list · favorite"]
  reduce["reduceBrowse"]
  state["BrowseState"]
  event["BrowseEvent<br/>cursor · folder-opened · folder-closed<br/>at-root · list-changed · favorite"]
  entries["browseEntries"]
  view["family view"]

  intent --> reduce
  reduce --> state
  reduce --> event
  state --> entries --> view
  event --> view
```

### The list

`browseEntries(library, state)` lists:

- at the root, the folder bars: chart folders, then course folders, or the library's `rootFolders` unsorted;
- while searching at the root, every chart of the library that matches, flattened out of the folders; with
  `searchWholeLibrary` (the built-in screen), at every depth;
- inside a chart folder its charts, inside a course folder its courses;
- then the filters, the search at every depth, and the sort;
- with `searchSections` (the built-in screen), a text search's results continue past the library's: under a disabled
  bar of kind `section`, the matching charts of sources and tables that the library does not have, then the charts
  outside the library played lately, newest first, then the Be-Music Registry's
  results for the same text in its order, or a bar saying its search runs, failed or found nothing. A chart is listed
  once, in the first part that has it (`buildLibrarySearchSections`).

The search reads a chart's title, subtitle, artist, sub-artist (`#SUBARTIST` or `#MAKER`, or bmson's `subartists`),
genre and file label, a folder's label and a course's name. The search text is trimmed and lower-cased. When a bar holds
the whole text in one field, the search lists the bars that do, so `Fixture A` does not list every `Fixture` with an `a`
somewhere. Otherwise the text is split at its spaces, and a bar matches when it holds every word, in any order
(`textSearchMatcher`). A chart's words may be in different fields, so `roop colorbar` finds the title `colorbar` by the
artist `roop`. The difficulty filter lists the charts of that difficulty: a chart's `#DIFFICULTY`, else the one its
names, then its note count, suggest (a chart with none is listed only under `ALL`); the key-mode filter lists the charts
of that key mode and the courses of that key mode (a course that names none, and a NEW COURSE bar, stay listed). Folder
bars are never filtered out. The sorts are LR2's (`OFF`, `LEVEL`, `TITLE`, `CLEAR`) and beatoraja's (`ARTIST`, `GENRE`,
`BPM`, `NOTES`, `LASTPLAY`); folders sort by label, courses keep their order, and the sort is stable. `CLEAR` sorts by
title and `LASTPLAY` keeps the library's order until records feed the sort.

The built-in screen adds three sorts that take the Be-Music Scoreboard's records (`SCOREBOARD_SORTS`): `RIVAL_DIFF`,
`RANK` and `CLEAR_RATE`. The model does not read them: the host gives one folder's order as a number per chart
(`Library.folderOrder`, `sortEntriesByKeys`), naming the folder by `libraryFolderKey`. Until it does, and in any other
folder, the list keeps the library's order; charts without a number come last. LR2's cycle (`SORT_CYCLE`) and
beatoraja's leave them out.

A search that starts with `?` is a chart filter expression instead (`parseBrowseSearch`): the text after the `?` is
the SQL `WHERE` clause beatoraja's random courses use, with an optional `ORDER BY` / `LIMIT`
([course.md](course.md#beatoraja-random-courses)), so `?level >= 12 AND score.clear < 5` lists the level-12-and-up
charts not yet cleared on HARD. It is only trimmed, so its string literals keep their case. Like a text search it lists
the charts of every folder at the root and filters the open folder below it; it lists no folder or course bar. Each
chart is read through `library.chartFilterRecord` (the song columns, the best record for `score.*`, the song
information for `information.*`), else through `libraryChartFilterRecord`, which knows only the library entry. An
`ORDER BY` of its own orders the list instead of the sort; `ORDER BY RANDOM()` is refused, as the list has no random
source. An expression that does not parse filters nothing, and `browseSearchError` gives the reason for the screen to
show; `?` alone is an expression still being typed and filters nothing either.

The list is kept per open path while the library (its `chartFilterRecord` included), the search and the list options
stay the same, so a select screen
can read it every frame.

### Commands

| Command         | What it does                                                                                                                                                           | Event                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `move`          | Moves the cursor by a number of bars, wrapping past either end                                                                                                         | `cursor` with the step asked for |
| `jump`          | Puts the cursor on a bar, clamped (Home / End, a click)                                                                                                                | `cursor` with the shortest step  |
| `random`        | Puts the cursor on a random bar other than the focused one; the random draw is an input                                                                                | `cursor`                         |
| `open`          | Opens the focused folder bar at its first bar                                                                                                                          | `folder-opened`                  |
| `close`         | Backs out onto the bar of the folder it leaves, wherever the list moved it; at the root there is nothing to back out of                                                | `folder-closed`, or `at-root`    |
| `search`        | Sets the search text; the cursor goes to the top when the query changes                                                                                                | `list-changed`                   |
| `list`          | Changes the sort or a filter; the cursor stays on the focused bar while it is still listed                                                                             | `list-changed`                   |
| `folder-filter` | Filters the open chart folder by text, source, playable, lamp, DJ level, or a level, BPM or note range; the cursor stays on the focused chart while it is still listed | `list-changed`                   |
| `favorite`      | Marks or unmarks the focused chart in the song or chart favourites, or the focused course in the course ones                                                           | `favorite`                       |

A command that changes nothing returns the same state and the `none` event. `wrappedCursorDelta` maps a jump to the
shortest step around the list, keeping the key's direction on lists of two or three bars.

### Snapshot

`captureBrowse` turns a browse state into plain data (`BrowseSnapshot`) to keep across the scenes a play goes through
and across library rebuilds: the folders by label, the cursor at every depth, the focused bar's key, the search, the
list options, the open folder's filter and the favourites, and on the built-in screen the positions and sorts kept for
other key filters and folders. `restoreBrowse` takes it back over the library as it is then:

1. the search, list options and favourites as saved;
2. the folder path walked by label as far as it matches, each parent cursor put on the bar of the folder opened from it;
3. the cursor in the list shown on the saved bar when it is still listed, else on the saved index clamped to the list;
   when the walk stopped early, the cursor saved for the depth it stopped at, clamped.

When the walk stops early, or the snapshot says `locate` (a link to a chart) and the saved bar is not where the path
leads, the bar is looked for where the library lists it first (`locateLibraryEntry`, a walk of the folders in list
order). So a position carried from the LR2 or beatoraja tree to the built-in categories, or the other way, lands on
the same chart.

This covers the course-folder restore fixes: the root lists the course folders after the chart folders, so a cursor
left in a course folder comes back; the cursor kept is the live one at every depth; and a course bar is found by its
key after a course run, even when a NONSTOP run replaced the library. Every select screen keeps a `BrowseSnapshot`
across a play.

### Behaviour choices

The built-in / LR2 and beatoraja columns are how the select scenes behaved before they moved onto the model; every
family's select screen follows the model now.

| Behaviour                            | Built-in / LR2 select                                                 | beatoraja select                                                         | The model                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Folder bars under a key-mode filter  | All listed                                                            | Regrouped from the filtered charts; empty ones vanish                    | All listed (LR2)                                                                          |
| A chart's key mode                   | bmson `mode_hint`, else the play variant, 24-key folded onto 7 / 14   | The play variant, 24-key modes apart                                     | bmson `mode_hint`, else the play variant, 24-key modes apart (LR2 has no 24-key mode)     |
| Key-mode filter values               | All, 5, 7, 10, 14, 9 keys                                             | Adds 24 keys and 24 keys double                                          | Both (`KEYS_24`, `KEYS_48`) and the generic bmson key counts                              |
| Difficulty filter                    | Yes                                                                   | None                                                                     | Yes (LR2)                                                                                 |
| Fields the search matches            | Title, subtitle, artist, genre, file label; folder label; course name | Title, subtitle, artist, genre                                           | The built-in / LR2 set and the sub-artist                                                 |
| Search inside a course folder        | Filters the courses by name                                           | Not filtered                                                             | Filters (LR2)                                                                             |
| Search text                          | Trimmed and lower-cased                                               | Lower-cased                                                              | Trimmed and lower-cased; the text is kept as typed for display                            |
| Sorts                                | Off, level, title, clear                                              | Default, title, artist, genre, level, BPM, notes, last play              | Both; the built-in screen adds the Scoreboard's                                           |
| Root folders under a sort            | Sorted by label                                                       | Not sorted                                                               | Sorted by label (LR2)                                                                     |
| Text order                           | Runtime locale, case-insensitive                                      | Japanese locale                                                          | Runtime locale, case-insensitive                                                          |
| Level order                          | `parseFloat`, missing last, equal levels by title                     | `parseInt`, missing last, stable                                         | The whole text as a number (`12+` counts as missing), missing last, equal levels by title |
| Cursor after a sort or filter change | Back to the top                                                       | Stays on the focused bar, else clamped                                   | Stays on the focused bar, else clamped: keeps the player's place                          |
| Cursor after a search change         | Back to the top                                                       | Back to the top                                                          | Back to the top                                                                           |
| Moves past either end                | Wrap                                                                  | Wrap                                                                     | Wrap                                                                                      |
| Home / End and clicks                | A click puts the cursor on the bar                                    | Home / End clamp                                                         | `jump` clamps                                                                             |
| Random select                        | None                                                                  | A random bar other than the focused one                                  | Yes (beatoraja), the draw an input                                                        |
| Back out at the root                 | Nothing happens                                                       | Cancel sound, leaves the screen                                          | `at-root` event: the session decides                                                      |
| Favourites                           | None                                                                  | Song and chart lists; a folder bar marks its first chart                 | Song (music), chart and course lists, for a focused chart or course                       |
| Snapshot contents                    | Folder path, cursor in the deepest list                               | Folder path, cursor per depth, filter, sort, LN mode, favourites, search | Folder path, cursor per depth, focused bar's key, search, list options, favourites        |
| Parent cursors on restore            | 0 (backing out landed on the first folder bar)                        | As saved                                                                 | The opened folder's bar, found by label                                                   |
| Restore when a folder is gone        | Nothing restored                                                      | Root, at the cursor saved there                                          | As far as the path matches, at the cursor saved there; `restoredDepth` says how far       |
| A new library with one chart folder  | Opens it                                                              | Root                                                                     | Left to the session                                                                       |

beatoraja's LN mode override (the LNMODE button) is not part of browsing: it is the play option `longNoteMode`
(`LN` / `CN` / `HCN`), which a play applies to a chart that leaves its long-note mode undefined.

A select session of the web runtime makes the choices the model leaves to it with its family's select policy
(`session/select/select-policy.ts` in `@be-music/player-browser`). On the built-in and LR2 screens a back-out at the root
does nothing, a library of one chart folder opens it when there is no position to restore, and the sort and the
filters are the play options', which a restore keeps. The beatoraja policy
leaves the screen at the root with the cancel cue, opens a library at its root, keeps its MODE and SORT in the browse
position (a restore brings them back), reads beatoraja's keys (page keys, Home / End, R for a random bar) and plays a
folder's cue without the cursor cue. Under every family a restore goes as far as the path matches.

## Play options

`PlayOptions` is what the player picks before a play: hi-speed and HS-FIX, autoplay, BGA mode and size, the score
graph, the list's sort and filters, HIDDEN / SUDDEN per side with the lane cover height and switch, auto scratch, DP
FLIP, note arrangement and gauge type per side. `@be-music/player-skin-sdk` exports it as `BeMusicPlayOptions`.

- `DEFAULT_PLAY_OPTIONS` are the values a player starts with (hi-speed 2.0, BGA on and extended, the score graph on).
- `PLAY_OPTION_CHOICES` lists each enum or on-off option's choices in its LR2 button cycle order (`BGA_CYCLE`,
  `SORT_CYCLE`, `HIDDEN_SUDDEN_CYCLE`, …); `nextChoice` and `cyclePlayOptionValue` step through them either way.
- `resolvePlayOptionValue` validates a value set from untyped input (a Be-Music Skin, stored settings): a value outside
  the option's choices is dropped, a number is clamped (`clampHiSpeed`, `clampShutter`). `resolvePlayOptions` makes
  stored options whole and valid.
- `isListPlayOption` names the options that change the bar list.
- The hi-speed range (`HISPEED_MIN` … `HISPEED_MAX`, `HISPEED_STEP`, `snapHiSpeed`), a step under HS-FIX
  (`stepPlayerHiSpeed`: the player's hi-speed moves on its own grid, the drawn one is that times the chart's HS-FIX
  multiplier) and the eased scroll (`easeHiSpeed`, `HiSpeedTransition`).

## Play state

The play state (`PlayState`) is what every gameplay screen reads of a play: the running gauge and EX score with their
graphs, the combo and max combo (and a course stage's course-wide combo), every timed judgment with the early / late
count of each judgment, and the view — the hi-speed and the lane covers. It is immutable and fed by events through
`reducePlayState`: the engine's frames and judgments (an empty POOR's too), its `note-passed` command (through
`playEventFromUICommand`), a seek (`seek`, with the engine's `PlaySeekSnapshot`), the final summary, and the player's and
the host's hi-speed and cover changes. No clock is read: chart time and play-clock time come in with the events.

```mermaid
flowchart LR
  engine["engine<br/>frames · judgments · commands"]
  input["player · host<br/>hi-speed · covers"]
  reduce["reducePlayState"]
  state["PlayState"]
  toResult["playResultFromPlayState"]
  result["PlayResult"]
  views["family views"]

  engine --> reduce
  input --> reduce
  reduce --> state
  state --> views
  state --> toResult --> result --> views
```

- **Graphs.** They start at the gauge the play starts with (from `createPlayState`, else the first frame) and take a
  sample of the gauge (in percent of its maximum) and the EX score at each judgment and each empty POOR, at the
  judgment's chart-time fraction. The result adds a last sample where the play ended.
- **Combo.** The combo the engine publishes, the longest kept as the max combo; a frame's combo, max combo and course
  combo, when it carries them, are the engine's own and win. A final summary that is a full combo (every note GOOD or
  better, none BAD or POOR; a mine hit is no note's POOR) makes the max combo every note, as the combo never broke. Where the summary carries its own
  verdict (`fullCombo`), that decides, and the max combo is the notes hit: a `#CONDITIONAL` branch may hold more or fewer
  than the total. A course stage runs the course combo on from the one carried in (`reduceCourseCombo`).
- **Seek.** The engine rebuilds a play that seeks from the chart's start to the second sought and sends what it reached
  (`PlaySeekSnapshot`: the summary, the combo, the max combo and every judgment before the second, each with its chart
  second and the gauge and EX score right after it). The `seek` event makes the state that one: the graphs from their
  start sample with one sample per judgment, the judgment of every note, the timed judgments (their play-clock time worked
  back from the seek's at the play's tempo) with their early / late counts, and the snapshot's gauge, EX score and
  combos; the chart's length and the view stay. A play rebuilt this way equals one that judged the same notes live. A two-player play has a
  snapshot for each player, and each player's state takes their own.
- **Judgment totals** (`countJudgmentTotals`). What a score's counts come to, for every screen of every family: the
  notes judged so far (`judgedNotes`), the notes missed (`notePoor`) and the combo breaks (`comboBreaks`: the BADs and
  the notes missed) leave out the empty POORs and the mine hits, and the BP (`missCount`) includes both. The rule is the
  engine's (`@be-music/player-engine/ruleset`). A score's `poor` never has the empty POORs; the POOR a screen shows stands
  beside it (`DisplayedScore.shownPoor`) and includes them under LR2.
- **Judgment timings.** Each PERFECT … POOR judgment with a timing, with its play-clock time and lane;
  `recentJudgeTimings` is the latest 64 for a live meter (one array per judgment list). Each judgment's early and late
  count (beatoraja's) comes with them.
- **Judgments.** The judgment of every note (`judgments`), at its chart second and with its lane: the timed ones, and
  the autoplayed notes `judgeTimings` leaves out. An empty POOR judges no note and is not among them.
- **Hi-speed** (`HiSpeedState`). The player's hi-speed, on their own scale, and the drawn one the notes scroll with: the
  player's times the chart's HS-FIX multiplier (`resolveHSFixMultiplier`: MAXBPM, MINBPM, AVERAGE and STARTBPM keep
  that BPM at the player's hi-speed; CONSTANT has multiplier 1 and scrolls on LR2's own 150-BPM distances). The player's keys step the player's value; a drawn value
  from a replay's recorded view (`hi-speed-drawn`) is taken as it is. A course's `no_speed` locks the player's changes;
  the host's setting and a replay's recorded hi-speed still apply, as a replay's recorded covers do. beatoraja's
  `no_speed` holds the hi-speed and the covers together (`LaneRenderer`), so a replay shows both as they were played.
- **Lane covers** (`LaneCoverState` per side). SUDDEN+, HIDDEN+ and LIFT, each with a height kept while it is off. A
  play starts with the select screen's options (`laneCoversFromPlayOptions`: the HIDDEN / SUDDEN mode per side, the one
  lane cover height, the LANE COVER switch, each side's LIFT height and switch, and FLOATING HI-SPEED); during the play a cover is raised (coming on), lowered (going off at
  nothing), switched or set outright (a replay), on one side or every side. Like the hi-speed, `no_speed` locks the player's
  changes; a cover set outright (`cover-set`: a replay's recorded covers, the host's setting) still applies.
  `resolveLaneCover` gives the covers as drawn, as fractions of the lane, HIDDEN+ scaled to the lane above the LIFT.
- **View settings.** `captureReplayView` is the view in the replay's units: the drawn hi-speed on the scene's
  hi-speed scale, the HS-FIX, each side's covers and the visible time at the main BPM (`resolveWhiteNumber`, the white
  number for a lane of a given length in beats: four for beatoraja's; LIFT left out, as beatoraja leaves it out).
  `resolveHiSpeedForWhiteNumber` is its inverse: the hi-speed that shows a recorded visible time, for a replay on
  another hi-speed scale. `ReplayViewCursor` walks a replayed log's view along the playhead.

### Behaviour choices

| Behaviour                  | Built-in / LR2 gameplay                           | beatoraja gameplay                                              | The model                                                         |
| -------------------------- | ------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------- |
| Graph start                | The starting gauge at 0                           | None                                                            | The starting gauge at 0                                           |
| Graph samples              | Each judgment and each empty POOR                 | Each judgment                                                   | Each judgment and each empty POOR                                 |
| Graph gauge value          | The gauge as it is                                | Percent of its maximum                                          | Percent of its maximum (the same on a gauge out of 100)           |
| Graph end                  | A last sample where the play ended                | None                                                            | A last sample where the play ended                                |
| Max combo of a full combo  | Every note, for AUTO only                         | The published combo                                             | Every note, for any play                                          |
| Timed judgments            | PERFECT … POOR, with time and lane; the latest 64 | Any kind, offset and kind only; the latest 50                   | PERFECT … POOR, with time and lane; the latest 64 by default      |
| Early / late per judgment  | None                                              | Counted                                                         | Counted (beatoraja; LR2 has none)                                 |
| HS-FIX                     | Applied                                           | Not applied                                                     | Applied (beatoraja's fixed hi-speed modes; LR2 has none)          |
| Hi-speed lock (`no_speed`) | Keys ignored, replay and host taken               | Keys ignored, engine change reverted, host taken                | Locked for the player; a replay's or the host's setting applies   |
| Covers at the start        | From the play options                             | Off                                                             | From the play options (LR2)                                       |
| Covers during the play     | Fixed                                             | Lane cover, LIFT and HIDDEN keys, wheel and buttons; every side | beatoraja's adjustments (LR2 has none), on one side or every side |
| HIDDEN+ lowered to nothing | —                                                 | Keys keep it on, the button turns it off                        | Off                                                               |
| Covers under `no_speed`    | —                                                 | Locked                                                          | Locked for the player; a replay's or the host's setting applies   |
| Visible time in the replay | Lane height less SUDDEN+ and LIFT                 | beatoraja's white number (LIFT ignored)                         | The white number (LIFT ignored)                                   |
| HS-FIX in the replay       | Recorded                                          | Not recorded                                                    | Recorded when set                                                 |

## Play result

`PlayResult` is the one payload every result screen reads, for a single play, a course stage, a whole EXPERT / GRADE
course run and a NONSTOP run (`run`: `single`, `stage`, `course`, `nonstop`): the score and the gauge's verdict, the
clear lamp by the one clear-lamp rule, the graphs, the judgment of every note, the timed judgments and their early / late
counts, the key lanes' judge windows (`judgeWindows`), the replay, the scroll modifier the play ran with
(`scrollModifier`) and the SCROLL values it drew (`scrollModifierTimeline`), the options and the target as they stood at
its end (`playOptions`, `target`), whether the play skin flips the result (`flipResult`), and the course a stage or a run
belongs to (`course`, a course view). A course run's scroll modifier is that of the stage last played.
`@be-music/player-skin-sdk` exports it as `BeMusicResultData`.

What follows from the play and not from a skin is worked out once, by the builders below, and is required on every
result: the lamp (`lamp`), the BP (`missCount`), the gauge on its own scale (`finalGauge`), whether the play was assisted
(`assisted`), whether its score may better a record (`savesScore`) and its BATTLE mode (`battleMode`). A replay played
back says them of the play it recorded, not of the options selected now. A screen shows these and never works them out
again. `packages/player-browser/src/view/result-conformance.test.ts` reads a table of plays through every skin family and
fails on a difference that its list of exceptions does not explain.

- `playResultFromPlayState` reads a play's result off its final play state.
- `playResultFromCourseRun` reads a course run (`ReplayCourseResult`) as one play: the summed score, LR2's money score
  over the course's notes under LR2 (plugout's own score under plugout), the course under its first stage's chart, the stages reached, the trophy and the
  run's BP (`courseRun`). Its graphs are the history it is given: the last stage's, as LR2 draws a course result, or every
  stage's joined (`joinCourseStageHistories`), as beatoraja draws one; `courseRun.stageHistories` keeps every stage's.
- `playResultFromNonstopRun` reads a NONSTOP run, which is one play of its stitched chart: the result of that play, with
  only what the course decides said over it (the lamp and the verdict, the BP, the course's name, the stages reached and
  the trophy). A practice run leaves no course log and reads as its play. `playResultFromCourseRun` reads a NONSTOP run
  whose play is not at hand from its course log alone.
- `resolveResultPresentation` says how a run is shown, as LR2 does: a course run on the course-result skin with the
  course jingles and no quick retry; a NONSTOP run as a single play.

A course run's verdict reads COURSE CLEAR / COURSE FAILED from `run: 'course'`, which replaces the `courseResult` flag.

## Course view

`CourseView` is the course a screen shows — the bar under the cursor, the running course and its stage, the course of a
result: its kind, title, stages (title, subtitle, level, difficulty), the stage being played, and a NONSTOP course's
connections (`resolveCourseView`). `CourseComboState` is a course stage's course-wide combo: carried in, running on with
the stage combo until the first break, then the stage combo (`createCourseCombo`, `reduceCourseCombo`).

## System sounds

A theme's sounds are a `SystemSoundSet`: one `SystemSound` (bytes, a path in the theme's files, or both) per slot —
the select cues (`cursor`, `decide`, `cancel`, `folderOpen`, `folderClose`, `optionOpen`, `optionClose`,
`optionChange`), the play-stop cue (`playStop`), the select BGM and the decide jingle, the result jingles (`clear`,
`fail`, `result`, `courseClear`, `courseFail`), the sounds a result closes with (`resultClose`, `courseClose`) and
beatoraja's guide sounds (`guidePG` … `guideMS`).

- An LR2 theme's sounds come by bytes from its theme load, and the host fills the slots it plays (the web player's LR2
  theme service fills the select ones). `LR2_SOUND_SET_SLOTS` maps each command of an LR2 sound set to its slot
  (`SCRATCH` is the cursor cue, `PANEL_*` the option panel ones).
- `systemSoundSetFromBeatoraja` reads a beatoraja theme's cue paths and select BGM path (played through the theme's
  audio) and its jingles (by bytes). beatoraja has no option panel cues; LR2 has no cancel cue.
- `resolveResultJingles` picks a result's jingles from the first set with any (the theme whose result skin is shown,
  then the others), kept whole; a course run's plays the course jingles, falling back to clear / fail.
  `resolveResultJingle` picks one by the verdict, falling back to the generic one.
- `browseSystemSound` is the cue for what a browse command did: the cursor cue, the folder cues, the cancel cue on
  backing out at the root, the option-change cue when the sort or a filter changed the list. `startSystemSound` is the
  decide cue for a chart, a playable course or a NEW COURSE bar, the cancel cue for a course with a stage missing, and
  none for a folder.

## Where the helpers moved

| Helper                                                                              | Was in                                        | Now                                                                                    |
| ----------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------- |
| `BrowserSongEntry`, `BrowserFolderNode`, `BrowserCourseEntry`, …                    | `@be-music/player-skin-sdk`                   | `LibraryChart`, `LibraryFolder`, `LibraryCourse`, … (the old names are removed)        |
| `BeMusicPlayOptions` and its value types                                            | `@be-music/player-skin-sdk`                   | `PlayOptions`, … (aliased in player-skin-sdk)                                          |
| `BeMusicResultData`, `GaugeHistorySample`, `ScoreHistorySample`                     | `@be-music/player-skin-sdk`                   | `PlayResult`, … (aliased in player-skin-sdk)                                           |
| `BeMusicJudgmentKind`, `BeMusicSide`, `BeMusicJudgmentTiming`, `BeMusicLaneCover`   | `@be-music/player-skin-sdk`                   | `JudgmentKind`, `PlaySide`, `JudgmentTiming`, `LaneCover` (aliased in player-skin-sdk) |
| `groupSongsByFolder`, `resolveChartPlayVariant`                                     | `player-browser` collection                   | `groupChartsByFolder`, `resolveLibraryChartPlayVariant` (player-browser's are removed) |
| `matchesSearchQuery`, `wrappedCursorDelta`                                          | `player-browser` core select                  | Same names (the re-exports are removed)                                                |
| The core select's sort and difficulty filter                                        | `player-browser` core select (private)        | `sortLibraryEntries`, `chartMatchesDifficultyFilter`                                   |
| `resolveSelectNavigation`                                                           | `player-browser` core select                  | Removed: the select session restores a `BrowseSnapshot` with `restoreBrowse`           |
| `DEFAULT_PLAY_OPTIONS`, the option cycles                                           | `player-browser` core select                  | Same names (the `DEFAULT_PLAY_OPTIONS` re-export is removed)                           |
| `resolveSkinPlayOptionValue`, `cycleSkinPlayOptionValue`                            | `player-browser` core select                  | `resolvePlayOptionValue`, `cyclePlayOptionValue`                                       |
| The hi-speed range and steps                                                        | `player-browser` `scene/hi-speed.ts`          | Same names (the re-exports are removed)                                                |
| `SceneCourseInfo`, `resolveSceneCourseInfo`                                         | `player-browser` `scene/course-info.ts`       | `CourseView`, `resolveCourseView` (the old names are removed)                          |
| `PixiPlayOptions` and the other `Pixi*` play-option types, `PixiGameplayResultData` | `player-browser` scenes                       | `PlayOptions`, …, `PlayResult` (the old names are removed)                             |
| `CourseComboState`, `createCourseCombo`, `advanceCourseCombo`                       | `player-browser` `scene/core/course-combo.ts` | Same names, but `advanceCourseCombo` is replaced by the pure `reduceCourseCombo`       |
| `ReplayViewCursor`, `resolveBeatorajaReplayView`                                    | `player-browser` `scene/replay-view.ts`       | `ReplayViewCursor`; every play view resolves its view with `captureReplayView`         |
| `buildCourseResultData`, `joinCourseStageHistories`, `resolveResultPresentation`    | `app-play` `course-result.ts`                 | `playResultFromCourseRun`, … (re-exported under the old names)                         |

Every family's select screen browses with these models (`reduceBrowse`, `browseEntries`, `captureBrowse` /
`restoreBrowse`, `browseSystemSound`). Every play screen keeps one `PlayState` and reads its result off it
(`playResultFromPlayState`), so every play follows the model's play-state choices above: a full combo's max combo is every
note for any play, the result carries each judgment's early / late count, and the replay's visible time is the white
number (`captureReplayView`). Every screen of the web runtime is a scene session on these models. The skin packages
map the models to each skin's vocabulary: `@be-music/skin-beatoraja/scene` to beatoraja's ids (see
[beatoraja-skin.md](./beatoraja-skin.md#scene-mapping)).
