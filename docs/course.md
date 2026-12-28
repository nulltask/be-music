[Japanese version](./course.ja.md)

# Courses and dan certification

A **course** groups several charts into one run. In **dan certification (段位認定)**, the stages share a class gauge and the run produces a single result.

Be-Music imports LR2 and beatoraja course files, difficulty-table headers, and Nanasi Groove 2 chart lists. All four sources become a `CourseDefinition` in `@be-music/player-engine/course`, so the player uses the same model for every course.

For how the browser moves between course screens, see [Courses and dan certification](./player-browser.md#courses-and-dan-certification).

```mermaid
flowchart LR
  lr2[".lr2crs<br/>(LR2, XML)"] -->|parseLR2CourseFile| def["CourseDefinition"]
  bjson["course/*.json<br/>(beatoraja)"] -->|parseBeatorajaCourseFile| def
  table["table header.json<br/>course / grade"] -->|parseTableHeaderCourses| def
  n2x[".n2x<br/>(Nanasi Groove 2)"] -->|parseN2XCourseFile| def
  def -->|"resolveCourseStages<br/>(by SHA-256, then MD5)"| resolved["ResolvedCourse<br/>stages + playable"]
```

## The course model

| Field         | Meaning                                                                                                                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Course title.                                                                                                                                                                                                                             |
| `kind`        | `grade` (dan certification), `expert` (chained stages on the player's gauge) or `nonstop` (stages stitched into one continuous play).                                                                                                     |
| `stages`      | The charts in order, each by chart-file `md5` and / or `sha256` (lower-case hex), with an optional `title` and `artist` to show for a chart that is not found locally. An `.n2x` stage names its chart by `path` until the host finds it. |
| `constraints` | beatoraja's course constraints by their table-header name (below). Unknown names are dropped and only the first constraint of each group is kept, as beatoraja's `CourseData.validate` does.                                              |
| `trophies`    | beatoraja trophies, easiest first: `{ name, missRate, scoreRate }`. A result earns the last trophy whose BP rate is at most `missRate` % and whose score rate is at least `scoreRate` %.                                                  |
| `release`     | beatoraja's `release`. `false` keeps the course's scores off any ranking.                                                                                                                                                                 |
| `keyMode`     | The key mode the course is meant for, when the source says (LR2 `line`, table `mode`).                                                                                                                                                    |
| `source`      | Which format the course came from, with the raw LR2 hash for `.lr2crs`.                                                                                                                                                                   |

### Constraints

| Name                                                             | beatoraja enum               | Group    | Meaning                                            |
| ---------------------------------------------------------------- | ---------------------------- | -------- | -------------------------------------------------- |
| `grade`                                                          | `CLASS`                      | option   | Dan course; no lane option.                        |
| `grade_mirror`                                                   | `MIRROR`                     | option   | Dan course; MIRROR allowed.                        |
| `grade_random`                                                   | `RANDOM`                     | option   | Dan course; random options allowed.                |
| `no_speed`                                                       | `NO_SPEED`                   | speed    | No hi-speed (or lane cover, lift, HIDDEN) change.  |
| `no_good`                                                        | `NO_GOOD`                    | judge    | No GOOD window.                                    |
| `no_great`                                                       | `NO_GREAT`                   | judge    | No GREAT or GOOD window.                           |
| `gauge_lr2` / `gauge_5k` / `gauge_7k` / `gauge_9k` / `gauge_24k` | `GAUGE_LR2` … `GAUGE_24KEYS` | gauge    | Which class-gauge table set the course uses.       |
| `ln` / `cn` / `hcn`                                              | `LN` / `CN` / `HCN`          | longNote | Long-note mode for charts that leave it undefined. |

Table headers write the left-hand names; beatoraja's own course files write the enum names. Both are accepted. A course with an option-group constraint is a dan course (`kind: 'grade'`), as beatoraja's `CourseData.isClassCourse` decides.

## Formats

### LR2 `.lr2crs`

An XML `<courselist>` of `<course>` elements with `title`, `line` (key mode), `type` and `hash`. LR2 reads the field names case-sensitively, and so does Be-Music.

- **Encoding.** A byte-order mark wins, then the XML declaration's `encoding`, then strict UTF-8, then Shift_JIS (`decodeCourseText`).
- **`hash`.** A 32-character header followed by one 32-character chart MD5 per stage. A course bar lists up to ten stages, but LR2 plays only the first five of any course, EXPERT and GRADE included (its chart loader clamps the stage count to 1-5 on every play, `LR2body.exe` 0x4b0b0f), so a course is read as those five. `countLR2UnplayedStages(course)` counts the stages left out, which the web player reports when a file is loaded. Character 10 of the header is the course type.
- **`type`.** `0` EXPERT, `1` NONSTOP, `2` GRADE, following OpenLR2 (its `expert` / `nonstop` / `grade` tables and skin ops 291-293). Without a `type` element the header's character 10 is used.
- **Constraints.** The format has none. A grade course gets `grade` and `gauge_lr2`: when a GRADE course starts, LR2 turns both sides' lane options off ([Main.cpp M1124-M1170](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/Main.cpp#L1124-L1170)), so only OFF is allowed. A table's legacy `grade` list keeps jbmstable-parser's `grade_mirror`.
- **LR2's other resets.** The same code also moves an EASY or G-ATTACK gauge pick to GROOVE and turns off HIDDEN / SUDDEN, the assists (auto scratch and the rest), BATTLE, DP FLIP, the play tempo (pitch), EXTRA MODE and the mania options (GAMBOL, ADD NOTES, LOUDNESS and the drawing effects). It leaves ADD MINES, ADD LONGNOTES and SUPERLOOP on. LR2 writes them into its config; a host applies them to the course's stages only, so the player's settings come back afterwards (`isLR2GradeCourse`, `resolveLR2GradeCoursePlaySettings` in `@be-music/player-engine/course`). They apply to a GRADE course read from `.lr2crs` or made with the course maker, not to a table's or beatoraja's grade.
- A course with no stage, a malformed stage hash or an unknown type is skipped.

### beatoraja `course/*.json`

An array of `CourseData` objects, or a single object (beatoraja's fallback read). Each has `name`, `hash` (stages with `md5` and / or `sha256` and a `title`), `constraint`, `trophy` and `release`.

- A missing name becomes `No Course Title`, and a stage without a title becomes `course N`.
- A course with no stage, or with a stage that has neither hash, is skipped, as `CourseData.validate` does.
- `kind` is `grade` with an option-group constraint and `expert` otherwise.

beatoraja's **random courses** (`RandomCourseData`) draw each stage from the charts an SQL `WHERE` clause selects in its song database. `parseBeatorajaRandomCourseData` reads `name`, `stage[].sql` (kept as `filter`), `constraint`, `rconstraint` (`distinct`) and `trophy`; drawing the charts is the host's job.

### Nanasi Groove 2 `.n2x` chart lists

Nanasi Groove 2 chart lists open as EXPERT courses. The stages follow list order. Import the list and its charts together with their folder paths intact. [n2x import and stage resolution](./n2x-spec.md)

### Difficulty-table headers

The table header (`header.json`) carries courses the way jbmstable-parser reads them:

- `course` as an array of groups (`Course[][]`), each group a folder of courses;
- `course` as one group (`Course[]`);
- otherwise the legacy `grade` list. Its courses all get `grade_mirror` and `gauge_lr2`.

A course takes its stages from `charts` (full table elements, which may carry `sha256`) or from `md5`. One whose charts lack a hash is skipped, and a stage without a title becomes `course N`, as beatoraja's `CourseData.validate` names it. Some tables (Stardust, for one) add `song_title` beside `md5`, the stages' titles in the same order: it is no part of beatoraja's format, which ignores it, and Be-Music reads it only for a stage's title, which shows while the stage is not in the library. The header's `mode` (`beat-7k`, `popn-9k`, …) sets `keyMode`.

#### Loading a table from its URL

A difficulty table is usually shared as the URL of its HTML page, which names the header in `<meta name="bmstable" content="header.json">`. `fetchTableHeaderCourses(url, fetchText)` loads the courses from that page URL or from the header JSON URL itself:

```mermaid
flowchart TD
  url["table URL"] -->|fetchText| body["response body"]
  body -->|JSON object| header["header.json"]
  body -->|HTML| meta["resolveTableHeaderURL<br/>(bmstable meta)"]
  meta -->|fetchText| header
  header -->|parseTableHeaderCourses| result["label + courses"]
```

- `resolveTableHeaderURL(pageURL, html)` finds the `bmstable` meta (attribute order, quoting and case do not matter) and resolves its `content` against the page URL. It gives `undefined` when the page has none.
- The label is the header's `name`, else its `symbol`, else the host of the URL. The course groups are flattened into one list.
- Only the header is fetched. The song list behind `data_url` is not read.
- The caller passes `fetchText`, so the module stays runtime-neutral: a browser host wraps `fetch`, a CLI can read from disk or the network. Fetch errors propagate; a page without a header, or a header that is not a JSON object, throws.

### beatoraja random courses

beatoraja's command-folder file (`folder/default.json`, `BarManager.CommandFolder`) can hold **random courses** (`rcourse`, [`RandomCourseData`](https://github.com/exch-bms2/beatoraja/blob/8320241d8481e0826c703878c3eba01cd81ca3e4/src/bms/player/beatoraja/select/RandomCourseData.java)). Each stage is an SQL `WHERE` clause over the song database instead of a chart, and the stages are drawn when the course starts. `parseBeatorajaCommandFolderFile` reads them into `RandomCourseDefinition`s, one group per folder that has any.

```mermaid
flowchart LR
  file["folder/default.json"] -->|parseBeatorajaCommandFolderFile| rdef["RandomCourseDefinition"]
  rdef -->|"drawRandomCourse(definition, songs, random)"| def["CourseDefinition"]
  def --> play["played like any course"]
```

- **Filters.** Be-Music has no song database, so `parseCourseChartFilter` / `evaluateCourseChartFilter` read the clause and test each chart (`CourseChartRecord`) with SQLite's comparison rules. The subset covers comparisons, `AND` / `OR` / `NOT`, `IN`, `LIKE`, `BETWEEN`, `IS NULL` and arithmetic over the columns listed under [Filter columns](#filter-columns). beatoraja joins `song` with the player's `score` and `scorelog` and with `information`, so a column more than one of them has must be qualified: an unqualified `sha256`, `mode`, `notes`, `date`, `clear`, `combo`, `minbp` or `avgjudge` is ambiguous to SQLite, and the filter is refused (write `song.mode = 7`, not `mode = 7`). A column only one table has can go unqualified (`playcount`, `density`). A trailing `ORDER BY` (expressions or `RANDOM()`, `ASC` / `DESC`, `NULLS FIRST` / `LAST`) and `LIMIT n [OFFSET m]` / `LIMIT m, n` cut the selection before the draw, as beatoraja's own `folder/default.json` does for MY BEST (`playcount > 0 ORDER BY playcount DESC LIMIT 10`); `selectCourseCharts` applies them, ties keep the candidates' order, and `RANDOM()` reads the injected `random`. Anything else (an unknown column, a column Be-Music has no source for, a function, a sub-query) is a parse error, and the stage selects no chart, as beatoraja's failing query returns none. The select screen's search runs the same filters: a search that starts with `?` is one ([scene-model.md](scene-model.md#browse)).
- **Drawing.** `drawRandomCourse(definition, candidates, random)` follows `RandomCourseData.lotterySongDatas`. Each stage draws uniformly from what its filter selects (after its `ORDER BY` / `LIMIT`); a stage without a filter draws from the previous stage's selection (every chart for the first). With `distinct`, a chart already drawn is drawn again, unless every candidate is taken. The result is a fixed course: `grade` when the definition has a lane-option constraint, else `expert`. `random` is injected, so a draw is reproducible.
- **Failure.** A stage whose filter does not parse, or selects nothing, stops the draw and is reported (`RandomCourseDrawFailure`).
- **Kept draws.** Once the decide screen opens (or direct play loads), the web host appends the fixed draw to its source folder, named `<name> yyyyMMdd_HHmmss` in local time and with `release: false`. PLAY and AUTO both keep draws. The cursor returns to the new bar, and starting it again plays the same stages without another draw. The host keeps at most 100 draws across all folders, oldest first, and drops the oldest on overflow. This history lasts only for the session; records and replays still use the course's stage identity.

### Filter columns

A filter reads three of beatoraja's tables (`SQLiteSongDatabaseAccessor.getSongDatas`, [beatoraja 83574048](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/song/SQLiteSongDatabaseAccessor.java#L344-L367)). Each column comes from what Be-Music knows of the chart; a column it has no source for is refused as an unknown column rather than read as a made-up value.

- **`song`** is the chart itself: `md5`, `sha256`, `title`, `subtitle`, `artist`, `subartist`, `genre`, `tag`, `path`, `level`, `difficulty`, `mode`, `notes`, `minbpm`, `maxbpm`, `length`, `judge`, `feature` and `content`. A missing text column reads as `''` and a missing number as 0, as beatoraja's `SongData` stores them.
- **`score`** is the player's best record on the chart under the active judge ruleset (Play options → Judgment windows), the record the select screen shows (`createCourseChartScore`). beatoraja joins it with `LEFT OUTER JOIN`, so a chart never played has every `score` column NULL: `score.clear < 5` skips it, `score.clear IS NULL OR score.clear < 5` takes it.
- **`information`** is the chart's song information (`SongInformation`), worked out from the chart the first time a filter reads it.

| Column                                             | Be-Music source                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `score.clear`                                      | The best lamp as beatoraja's `ClearType` (`beatorajaClearType`): NO PLAY 0, FAILED 1, ASSIST EASY 2, LIGHT ASSIST EASY 3, EASY 4, NORMAL 5, HARD 6, EX HARD 7, FULL COMBO 8, PERFECT 9, MAX 10 |
| `score.exscore`                                    | The best EX score. Be-Music's own column: beatoraja keeps the judgment counts instead                                                                                                          |
| `score.combo`                                      | The best max combo                                                                                                                                                                             |
| `score.minbp`                                      | The fewest BP                                                                                                                                                                                  |
| `score.playcount`                                  | The plays the record counts                                                                                                                                                                    |
| `score.notes`                                      | The chart's note count                                                                                                                                                                         |
| `score.sha256`                                     | The chart's SHA-256, on a chart with a record                                                                                                                                                  |
| `information.n` / `ln`                             | Taps / long notes on the keys; a CN or HCN counts its end too, as `BMSModelUtils.getTotalNotes` does                                                                                           |
| `information.s` / `ls`                             | The same on the scratch                                                                                                                                                                        |
| `information.total`                                | The TOTAL as beatoraja plays it: `#TOTAL`, a bmson `total` as a percentage of the default, else beatoraja's default for the note count (`BMSPlayerRule.validate`)                              |
| `information.density`, `peakdensity`, `enddensity` | The average, busiest-second and end densities (`computeBeatorajaChartDensityValues`, after `SongInformation`)                                                                                  |
| `information.mainbpm`                              | The BPM the most judged notes sit at (`resolveChartMainBPM`)                                                                                                                                   |
| `information.sha256`                               | The chart's SHA-256                                                                                                                                                                            |

No source, so refused: `song.folder`, `stagefile`, `banner`, `backbmp`, `preview`, `parent`, `date`, `favorite`, `adddate` and `charthash`; `score.mode`, the judgment counts (`epg`, `lpg`, `egr`, `lgr`, `egd`, `lgd`, `ebd`, `lbd`, `epr`, `lpr`, `ems`, `lms`), `avgjudge`, `clearcount`, `trophy`, `ghost`, `option`, `seed`, `random`, `date`, `state` and `scorehash`; `information.distribution`, `speedchange` and `lanenotes`; and every `scorelog` column, since Be-Music keeps no log of record updates. The select screen's search does not hash the charts, so there `md5` and `sha256` read as `''`.

## NONSTOP courses

An LR2 NONSTOP course (`.lr2crs` type 1) is not played stage by stage: LR2's chart loader stitches its stages (at most five) into one chart and plays it as a single run ([`ParseBMSFile`](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L25680), `LR2body.exe` 0x4b0690). The LR2-compatible placement accepts BMS stages. The intended placement also accepts bmson stages and mixed courses. A course of LRX stages (plugout's NONSTOP) stitches into an LRX chart that keeps each note's sound values, chain notes and hidden notes, with its long notes as CNs; LRX does not mix with BMS or bmson (`lrx-mixed`), and its stages share one lane type (`lrx-layout-mismatch`). This section covers how the stages are placed and stitched; the browser player plays the stitched chart ([player-browser.md](player-browser.md)).

**Connections.** Each stage but the last has a connection to the next, stored in the first ten characters of the course hash (`courseKeys`, `0`-`5`) and read by `parseLR2NonstopConnections` into `CourseDefinition.connections`:

| Digit | Connection | Placement after it                                             | Sound                      |
| ----- | ---------- | -------------------------------------------------------------- | -------------------------- |
| 0     | `fade`     | next first note within 0.5 measure                             | 10 s fade-out, 5 s fade-in |
| 1     | `fade-fit` | as `fade`, next stage time-stretched to this stage's final BPM | 5 s fade-in                |
| 2     | `cut`      | as `fade`                                                      | 0.2 s cross-cut            |
| 3     | `cut-fit`  | as `cut`, time-stretched                                       | 0.2 s cross-cut            |
| 4     | `blank1`   | within 1.5 measures                                            | 5 s fade-in                |
| 5     | `blank2`   | no cut, after a gap of more than 5 s                           | none                       |

**Placement** (`planNonstopCourse`, with `createNonstopStageTiming` reading a stage chart):

```mermaid
flowchart LR
  last["stage k: last note"] --> line["nearest bar line<br/>(boundary)"]
  line --> start["stage k+1 starts<br/>at the boundary"]
  start --> cut["cut leading measures<br/>until the first note is close"]
  cut --> shift["move earlier by<br/>the measures cut"]
```

- A stage hands over at the bar line nearest its last visible note, the earlier one on a tie ([L26432-L26458](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26432-L26458)). After `blank2`, at the first bar line more than 5 s later.
- The next stage starts at that line. Its leading measures are cut while its first note is 0.5 measure or more past the line (the binary compares `>=`; OpenLR2 reads `>`), more than 1.5 after `blank1`, and not at all after `blank2` ([L26888-L26960](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26888-L26960)). The stage is then moved earlier by the time of the measures cut.
- After a `-fit` connection the stage is time-stretched by the previous stage's final BPM over its `#BPM`; LR2 also changes the keysounds' pitch by that factor.
- The positions LR2 keeps as 32-bit floats are rounded the same way. OpenLR2 truncates the previous stage's last-measure time to an integer; the binary keeps it a float.

**LR2 placement.** `planNonstopCourse(..., { placement: 'lr2' })` follows the binary exactly, including what looks like a bug. LR2 never updates its `lastMeasure` after cutting a stage, so from the third stage on a stage starts at the previous stage's line _before_ that stage was cut: its time origin runs on by the previous cut at its own BPM and measure-0 length, and it is then cut by both. The result matches the intended placement while the tempo and measure lengths stay the same, and moves the stage when its first measures differ (by the previous cut × the difference). This placement also takes the first note as LR2's loader reads it: the first visible note in file order, lowered by any object on a later line. The default `'intended'` placement starts each stage where the previous one was placed and takes the first visible note.

**Stitching** (`stitchNonstopCourse`). The placed stages become one chart that the engine plays as a single chart:

- **Time-based scroll.** LR2 scrolls a NONSTOP play by time, a constant 150-BPM scroll ([L26529](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26529), [L27067](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27067)). The stitched chart therefore runs at 150 BPM, and each object sits where its own stage's timing (and FIT) puts it, to 1/9600 of a measure (about 0.17 ms).
- **Windows.** Each stage owns the time from the previous boundary to its own. Its bar lines there (from the one nearest its first note) become the stitched measures, and its STOPs there freeze the scroll. Notes, invisible notes, mines, BGM and BGA keep their place wherever they fall.
- **STOPs around another stage's objects** (stitching rule version 6). An object that falls inside another stage's STOP keeps its time: the scroll moves on by two grid steps (about 0.3 ms) just before the object, and the STOP goes on from there with its total length unchanged. STOPs of two stages that overlap become one. In bmson output, a long note that ends where a STOP starts ends there, not after the STOP. Earlier rule versions give an object inside a STOP the time the STOP starts, so it sounds and is judged too early.
- **The seam.** A later stage's note that lands more than 0.1 s before the previous stage's last note head, or within 0.1 s of it on a lane an earlier stage also used then, becomes background sound. A long note converted this way keeps only its head's sound ([L26988-L27010](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26988-L27010)). From stitching rule version 7 only taps and long-note heads count here, as in LR2. Earlier rule versions also take the end of a long note for one (in bmson output, its release sound), and leave the release sound of a converted long note behind.
- **Notes inside another stage's long note** (stitching rule version 6). A note that starts while a long note of another stage is held on its lane is left out: it is not judged, counted or sounded. LR2's lanes take a note only when it starts after the one before it has ended ([L27439-L27469](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27439-L27469)) [R]. From stitching rule version 9 a stage also leaves out the notes its own long notes cover, as it does alone ([player spec — Duplicate notes](./player-spec.md#duplicate-notes)); such a note of a bmson stage plays as background sound. Rule versions 6 to 8 keep a stage's own notes as written. Rule versions before 6 keep both notes, and in BMS output two such long notes can take each other's ends.
- **Extended BGA resources.** EXBMP-only filenames and BGA sub-region dependencies keep separate ids per stage, including reused source ids and filenames. `assetPath` rewrites the image paths; sub-region references, coordinates and placement follow their new ids. The stage's `bmpKeys` includes dependency ids. Dependency traversal is iterative and cycle-safe; a dependency that exceeds the BMS key space fails the stitch with `id-space`. Mixed bmson output retains long internal ids. Authored EXBMP color fields are preserved; transparent-color rendering remains a separate compatibility gap.
- **BGA opacity.** Nonzero hexadecimal `0B`–`0E` events keep their placed times in the flattened chart. Each stage window starts with that stage's effective values, including commands in a trimmed leading interval; a stage without commands restores opaque defaults, and a previous stage's tail cannot change the next stage's state. `map.stages[].bgaOpacity` retains independent histories on the stitched clock, including FIT and STOP timing, for hosts that crossfade stage-owned images. The field is omitted when the stage has no opacity commands. Native, Canvas, LR2 and beatoraja browser scenes consume these histories independently for every visible stage, multiplying each plane's opacity by its stage crossfade and skin opacity.
- **Keys.** Every stage's keysound, BGA and STOP keys are renumbered into one base-62 space (`#BASE 62`). BMS output holds at most 3843 of one kind. From stitching rule version 3, a course of BMS stages past that is stitched as bmson instead, which uses longer IR keys as needed (as output containing bmson stages does); four or five keysound-heavy charts often need it (a 7-key chart commonly uses 800-1,300 keysounds), and a NONSTOP RANDOM MIX of four or five stages failed to start before this. Earlier rule versions still refuse such a course (`id-space`), so their replays stitch as they did. BMS mines keep their damage value; bmson output carries explicit per-mine damage.
- **Rank and TOTAL.** The stitched chart opens with the first stage's `#RANK` and uses the `#TOTAL` of the last stage that declares one; LR2 overwrites TOTAL stage by stage. Each later stage's `#RANK` then takes over (`map.stageRanks`, below) under `lr2` and `beatoraja`. beatoraja has no NONSTOP; it judges each stage of a course by that chart's own rank. With `placement: 'lr2'` it switches where LR2 does, to its own windows for that `#RANK`. `plugout` keeps the first stage's windows, and DX Mode's are fixed.
- **Judgment rank of later stages** (`resolveNonstopStageRanks`). LR2's loader turns a later stage's `#RANK` into an object at the stage's start ([L26301-L26313](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26301-L26313)), which moves earlier with the rest of the stage when it is cut, and the play loop sets the judge windows when it gets there ([L12831-L12877](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12831-L12877), `LR2body.exe` 0x42be2f). With `placement: 'lr2'` the change comes there, at the stage's own time zero, which can be several measures before the previous stage's last notes; a stage without `#RANK` keeps the rank in force; and the windows come from LR2's own NONSTOP table (`resolveLR2NonstopRankWindowsMs`), which differs from the one a chart opens with (0x4b5835) for VERY HARD (PGREAT ±12 / GREAT ±24 / GOOD ±60 ms instead of ±8 / ±24 / ±40) and HARD (GOOD ±80 ms instead of ±60). The default `'intended'` placement switches halfway between the previous stage's last note and the stage's first one, to the windows a chart opening with that `#RANK` gets, and reads a stage without `#RANK` as NORMAL.
- **BPM readout** (`resolveNonstopTempo`, `nonstopBPMAt`). The stitched chart runs at 150 BPM, but LR2 shows each stage's own BPM: its loader inserts a later stage's `#BPM` as a BPM object (× the FIT rate) at the stage's start ([L26257-L26273](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26257-L26273)), and the play loop's BPM object sets the readout ([L12717-L12724](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12717-L12724)). `map.tempo` holds that readout: by default each stage's BPM over its own window; with `placement: 'lr2'` in LR2's event order (a later stage's `#BPM` from its time zero, and a stage's BPM changes from its last-measure line on dropped, except the last stage's, [L26970-L26976](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26970-L26976)).
- **For the host.** The result's map gives each stage its keys (for its sound bus and BGA layer), its window, the sound fades and the 3 s BGA crossfade the connection calls for, and whether LR2 announces the stage (only after a BLANK connection), plus the BPM readout (`tempo`) and the judge rank changes (`stageRanks`, for the engine's `stageRanks` option, which the replay records as `chart.judgeRank.stageRanks` so a replay and a re-simulation judge with them). `assetPath` lets the host prefix each stage's file paths: `wav`, `bmp` (images and videos) and `soundfont`. Each stage's `#BACKBMP` comes through `assetPath` as `map.stages[].backBMP`, and the stitched chart's own `#BACKBMP` is the first stage's. The browser's play screens show the shown stage's: an LR2 skin moves it with the stage it announces (after a BLANK connection), keeping the first stage's present / absent ops (194 / 195) as it is set up once; a beatoraja skin moves it at each stage's window. A stage without `#BACKBMP` shows none. Each stage's `#STAGEFILE` and `#BANNER` come through `assetPath` the same way, with its `#PLAYLEVEL` and `#DIFFICULTY`, as `map.stages[].stageFile`, `banner`, `playLevel` and `difficulty`, and the stitched chart's own are the first stage's, so the decide and play screens show them as the NONSTOP entry, which is built from the first stage's, does ([#1073](https://github.com/nulltask/be-music/issues/1073)). LR2's loader reads none of them while it stitches (OpenLR2 `ParseBMSFile` reads `#PLAYLEVEL` only into its key-mode check) [R], so no stage's value is the source's; the screens do not switch them per stage.
- **Each stage's own rules** (stitching rule version 4). The stitched chart keeps what a stage would do alone:
  - In bmson output, a BMS stage's keysounds still restart on retrigger (one voice per slot) and its layer images still key out black (`resources.wavSourceFormat` / `bmpSourceFormat`).
  - `#DEFEXRANK` applies in BMS output too: the first stage's becomes the chart's, and a later stage's takes over as `bms-exrank`.
  - A stage's `#EXRANKxx` changes (channel `A0`) inside its window become `bms-exrank-change` entries of `map.stageRanks`, which only the `lr2` ruleset applies, as for a chart alone. By default each holds from its time, or from the stage's own switch when it comes earlier, until the next stage switches; with `placement: 'lr2'` at its own time.
  - A stage's 97 / 98 volume changes inside its window are kept, and each later stage starts at the volumes it would alone (its own last change before the window, or full volume).
  - A stage's `#SCROLL` and `#SPEED` changes (channels `SC` / `SP`, bmson `scroll_events`) inside its window are kept, at the time they fall, and each later stage starts at 1. A SPEED value is held until just (1 ms) before the window ends, so the stitched chart does not ramp into the next stage's value. From rule version 8, the first stage to set SPEED also has its first value from its start on, and the stages before it stay at 1; earlier versions ramped SPEED from 1 at the stage's own time zero. LR2 reads neither, so this follows beatoraja; the stitched chart scrolls by time, so a value scales that time-based scroll as it scales the stage's own.
  - Each stage's mines explode with its own `#WAV00` (`map.landmineSampleKeys`, the engine's `landmineSampleKeys`), and a stage without one stays silent. LR2 itself plays a system sound (`#MINE` of the sound set, OpenLR2 [L7437-L7454](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L7437-L7454)), so `#WAV00` follows beatoraja as for a chart alone.
  - A negative-BPM reversal inside its stage's window (with `placement: 'lr2'`, before the window's end) becomes a `#BPMxx -150` object at its place. LR2's event pump stops there for the rest of the play, later stages included ([L12610](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12610), [L12717-L12723](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12717-L12723)), so the run fails unless every scorable note came before it, as the stage alone does. Earlier rule versions stitch the notes, BGM and STOPs past it as ordinary ones.
  - From rule version 6, a stage's [potions and dummy notes](./research/kaleidbeat-extensions.md#potion-notes) are kept, each potion with its own recovery. Earlier rule versions leave them out.
  - From rule version 7, a BMD stage's [synthesizer sounds](./research/kaleidbeat-extensions.md#length-and-tempo) play as they do alone: a slot becomes one stitched slot for each length its sound lasts, with the length, the voice and the SoundFont it has in the stage ([`resources.wavSynthesis`](./json-spec.md#per-slot-source-format)). Its mines keep their damage, which the chart writes in base 62. Earlier rule versions look for a file named after the sound, so the stage is silent, and read the damage in base 36.
- **Fields of the stage charts.** Every field of a chart has a rule for what the stitched chart does with it (`stitched-fields.ts`), and a field without one does not compile. The stitched chart opens with the first stage's `#TITLEIMAGE`, `#LOADINGFILE` and `#READYFILE` too. It leaves out what the entry or the theme decides for a course: previews, comments, the chart's own decide and result sounds, `#CHARFILE` and `#BGAOVERFLOW`.
- **Stages in different key modes.** A course that mixes key modes (5-key and 7-key stages, or SP and DP) is stitched, not refused. The stages' notes keep their channels, so the stitched chart plays in the layout that holds them all (5 and 7 keys in 7, 7 and 14 in 14, 5 and 10 in 10), and every note can be hit. LR2 does not refuse such a course either. Its course maker only takes charts in the first chart's key mode ([L12222](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12222)) [R], but its loader checks nothing: it takes the course's `line` as the key mode once ([L25734](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L25734) [R], `LR2body.exe` 0x4b0728 [D]), files every stage's notes under their own lanes and counts them all ([L27432-L27445](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27432-L27445)) [R], and judges all twenty lanes ([L12935-L12941](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12935-L12941)) [R]. The skin and the key config follow `line` (`Main.cpp` [L843-L850](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/Main.cpp#L843-L850)) [R]. So in a 5-key course, a 5-key skin neither draws nor binds a 7-key stage's sixth and seventh keys, and those notes are counted and always missed. Be-Music does not reproduce that under either placement, and does not read `line` to choose the layout: a course whose `line` is wider than its stages (7 with only 5-key stages) plays in 5 keys here and in 7 in LR2. This is a Be-Music policy ([#1073](https://github.com/nulltask/be-music/issues/1073)). Only `generic-*` layouts and LRX lane types must match (`generic-layout-mismatch`, `lrx-layout-mismatch`).
- **Foot pedals.** A stage whose channel 26 is a foot pedal keeps it when the stitched chart, bmson output included, has no other 2P note; with one, 26 is the 2P scratch, as in any double-play chart. Channel 17 is a foot pedal only by the chart's path ([KaleidBeat extensions](./research/kaleidbeat-extensions.md#key-modes-and-the-foot-pedal)), and the stitched chart has no path of its stages, so such a stage plays 17 as a FREE ZONE, and an unreached one counts it as one. This is a Be-Music policy.
- **Not covered yet.** The scroll of an object of one stage that sounds during another stage's STOP: it stands at the judgment line from the start of the STOP until its time.

**bmson stages.** Under `placement: 'intended'`, any bmson stage makes the output a bmson IR chart, including mixed BMS/bmson courses. LR2 placement refuses bmson. The stitch retains source-audio slice coordinates, continuation flags, long-note modes, hidden keysounds, mine damage and BGA layers. FIT preserves source-audio coordinates; keep-pitch playback converts them into stretched-buffer coordinates. LR2 and beatoraja apply each stage's own judge-rank units (`bmson` for raw `judge_rank`, `chart` for BMS `#RANK`, `bms-exrank` for `#DEFEXRANK`). The last stage's TOTAL retains its absolute or percentage unit. Course fingerprints still use the original stage fingerprints, and the earlier stitching rule versions remain available for the replays recorded with them (`NONSTOP_STITCH_VERSIONS`). See [ADR 0017](./adr/0017-bmson-nonstop.md).

**The pipeline** (`prepareNonstopCourse`, `resolveNonstopRun`, `buildNonstopCourseReplay`). A host stitches a course to play it, and the Scoreboard rebuilds a run's stitched chart to verify it, with the same steps, so the two agree on the chart that was played:

```mermaid
flowchart TD
  charts["stage charts, as loaded"] --> resolve["resolve control flow<br/>(drawn, or the recorded draws)"]
  resolve --> ln["applyCourseLongNoteConstraint"]
  ln --> stitch["stitchNonstopCourse"]
  stitch --> play["play the stitched chart"]
  play --> run["resolveNonstopRun"]
  run --> log["buildNonstopCourseReplay"]
```

- `prepareNonstopCourse(stages, options)` resolves each stage chart's `#RANDOM` / `#SWITCH` (with the stage's `randomDraws` when given, else drawn with `random`), applies the course's long-note constraint, and stitches the stages with the connections, placement and stitching rules. The host's asset plumbing comes in through `assetPath`, which gets the stage charts as played. A stage chart that does not resolve is refused as `stage-chart`.
- A course whose first stage has a note at its very start opens with a blank measure, as any chart does ([Note at measure 0](./play-options-modifiers.md#note-at-measure-0)). The player reads it from the stitched chart: the measure runs at the BPM the first stage opens at, even when a BPM change on its first beat replaces the header's, and a note on channel `17` of a `.pms` stage does not call for it. The later stages have none, as in LR2, where only the first stage has objects at time 0.
- `resolveNonstopRun(course, replay)` gives a play's `nonstop` record: how the chart was stitched, where each stage sat in the play with its draws, and the stage of every note.
- `buildNonstopCourseReplay(definition, course, replay)` builds the course replay: the stitched play, each reached stage cut out of it and named by its chart (the host's title and file hashes, and the chart fingerprint of the chart as loaded), and every stage never reached with the facts of its chart as played.

## Finding the stages

`resolveCourseStages(course, lookup)` matches each stage to a local chart: by SHA-256 when the stage has one, else by MD5, as beatoraja's `TableBar` does. A stage carrying both falls back to its MD5 when no chart has the SHA-256. A course with a missing stage is still listed, but it is not `playable`; LR2 shows such a stage as a song you do not own, and beatoraja refuses to start the course. A stage still named only by `path` (an `.n2x` stage the host found no chart for) is missing.

## Making a course

LR2 lets the player make their own EXPERT, NONSTOP and GRADE courses on the select screen ([L12148-L12269](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12148-L12269), [L11063-L11137](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11063-L11137)), and keeps them in its database rather than in `.lr2crs` files. `@be-music/player-engine/course` has the rules as pure functions:

```mermaid
stateDiagram-v2
    [*] --> Browsing
    Browsing --> Making: NEW COURSE bar
    Making --> Making: decide a song (append)
    Making --> Making: remove the last song
    Making --> Browsing: finish (saved)
    Making --> Browsing: cancel
```

- **Adding songs.** `appendCourseDraftStage` adds a song to the end of a `CourseDraft`: at most five songs (`LR2_COURSE_MAKER_MAX_STAGES`), all in the first song's key mode, keyed by the chart's MD5. The same song may appear twice. `removeLastCourseDraftStage` drops the last one, as LR2's right click does.
- **Saving.** `finishCourseDraft` turns the draft into a `CourseDefinition` shaped as `parseLR2CourseFile` would read it back. A NONSTOP course gets the default connection (LR2's button 268) after each of stages 1-5. A GRADE course reads as an LR2 grade (`grade`, `gauge_lr2`). A made course starts unranked (`release: false`): LR2 inserts it with `ir = 0` ([L17588-L17603](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L17588-L17603)) and beatoraja's course editor starts a new course with `release = false`, so its runs stay off the Scoreboard until the player flags it for IR (below).
- **The hash.** `buildLR2CourseHash` writes LR2's 32-character header (the connection after each of stages 1-10, `0`-`5`; the type at character 10; zeros elsewhere) and each stage's MD5. LR2 puts the first four characters of the player's password MD5 at characters 28-31; a browser has no password, so they stay `0`.
- **Editing.** `withNonstopConnection` changes the connection after one stage (LR2's buttons 240-248, which step through `stepLR2NonstopConnection`'s order: +1 on the right half, -1 on the left half). LR2 keeps a connection for each of stages 1-9 whatever the course's length. `CourseDefinition.connections` has one for every stage but the last, and the course is played and edited with these. The hash holds the first ten, so a course of twelve stages or more has some that only `connections` holds.
- **Constraints.** LR2's maker has none to set (its option-ban buttons were never built), so a made course takes `defaultCourseMakerConstraints` (a GRADE course reads as an LR2 grade, no lane option with the LR2 gauge; the others have none) unless the host sets them, as beatoraja's course editor does: `CourseDraft.constraints` while making, `withCourseConstraints` afterwards (one per group, normalized).
- **IR flag.** LR2 marks a course for IR in the `ir` column of its course tables, not in the `.lr2crs` file ([L19281-L19283](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L19281-L19283)): `LR2.exe` imports every course with `ir = 1`, and a course made in game starts at `ir = 0`. Be-Music's flag is the course's `release` (beatoraja's "publish" flag, which gates only the course result's IR send), so a flagged course's runs go to the Scoreboard as any released course's do.
  - Text 183 reads the selected bar's flag, `ON` or `OFF` (`optionstr.csv` `#COURSE_IR,OFF,ON`, [L8406](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L8406)). LR2 sets it for every bar, so a song bar, a folder bar, NEW COURSE and RANDOM MIX read `OFF`. `resolveLR2CourseIRText` (`@be-music/skin-lr2/state`).
  - Button 253 flags the selected course: on an unflagged course a click turns the flag on and plays `option_change`; on a flagged course it draws cell 1 and does nothing ([L11141-L11153](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11141-L11153)). The flag is one-way, as in LR2: once on, it cannot be turned off. `resolveLR2CourseIRButtonState` gives the cell; `CourseMaker.releaseCourse` flags a course of the player's own (a course from a file or a table is not theirs to flag).
  - A flagged course is read-only, as LR2 reads `ir = 1` as `courseReadOnly` ([L18078-L18080](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18078-L18080)): `WriteCourse` returns at once ([L17580-L17584](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L17580-L17584)) and buttons 240-248 are locked ([L11126-L11129](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11126-L11129)). `CourseMaker.isReadOnly` tells, and `stepConnection` and `setCourseConstraints` refuse such a course, so its stages, connections and constraints, which key its ranking (the course fingerprint), stay fixed. Renaming (text 170) and deleting (button 233) still work, as LR2's `ChangeCourseTitle` and `DeleteCourse` do; the name is not part of the fingerprint. A flagged RANDOM MIX becomes the player's own course, which the next draw keeps.
  - The flag is kept with the player's courses; a course stored without one (saved before the flag was kept) reads back unflagged, so no course turns read-only unless the player flagged it.
- **Sharing.** `serializeLR2CourseFile` writes courses as a UTF-8 `.lr2crs` that `parseLR2CourseFile` reads back into the same courses, but the format has no room for constraints or `release` (every course reads back released). Options → Course → **My courses…** exports a `.lr2crs` with each course's first five stages (`maxStages`), the ones LR2 plays; the player's own courses keep every stage in IndexedDB, read back with `maxStages: Infinity`, and a NONSTOP course's connections past the ten an LR2 course hash holds. `serializeBeatorajaCourseFile` writes a beatoraja `course/*.json` that keeps both (NONSTOP courses, which beatoraja lacks, are left out).

`CourseMaker` (`@be-music/player-browser/collection`) holds the player's courses and the course being made for a host, and `resolveCourseMakerFolders` lists them as LR2 does: one course folder per kind, each with its courses, then a NEW COURSE bar and, in EXPERT and NONSTOP, a [RANDOM MIX](#random-mix) bar.

## RANDOM MIX

LR2's RANDOM MIX bar draws a course from the library by level, BPM and stage count, then plays it ([L8709-L8775](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L8709-L8775), [L18387-L18474](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18387-L18474); LR2 beta3 `history.txt`, "ランダムコースオプションについて"). LR2 lists it after NEW COURSE in the EXPERT and NONSTOP course folders, not GRADE ([L18168-L18191](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18168-L18191)). `drawLR2RandomMix` (`@be-music/player-engine/course`) is the draw as a pure function: the randomness comes in as `random`, so a draw is reproducible.

```mermaid
flowchart TD
    count[Set stage count] --> first[Draw first stage]
    first -->|none| fail[No course]
    first --> window[Set BPM window]
    window --> rest[One chart per folder]
    rest --> prefer[Match favorite level]
    prefer --> course[RANDOM MIX course]
```

- **Settings.** `LR2RandomMixSettings` are LR2's `config.course` values, which select buttons 260-266 step and texts 190-196 show ([L11155-L11222](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11155-L11222), [L6153-L6218](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L6153-L6218)). `stepLR2RandomMixSetting` wraps around at both ends as LR2's `ButtonByInput` does. A level or BPM limit of 0 is no limit.

  | Button | Setting                     | Range       | Default | Text | At 0       | Otherwise |
  | ------ | --------------------------- | ----------- | ------- | ---- | ---------- | --------- |
  | 260    | `preferredLevel` (FAVORITE) | 0-99        | 0       | 190  | `OFF`      | `LEVEL n` |
  | 261    | `maxLevel`                  | 0-99        | 0       | 191  | `NO LIMIT` | `LEVEL n` |
  | 262    | `minLevel`                  | 0-99        | 0       | 192  | `NO LIMIT` | `LEVEL n` |
  | 263    | `bpmRange`                  | 0-99        | 10      | 193  | `NO LIMIT` | `+- nBPM` |
  | 264    | `maxBPM`                    | 0-990 by 10 | 0       | 194  | `NO LIMIT` | `n BPM`   |
  | 265    | `minBPM`                    | 0-990 by 10 | 0       | 195  | `NO LIMIT` | `n BPM`   |
  | 266    | `stageCount`                | 0-5         | 5       | 196  | `RANDOM`   | `n STAGE` |

- **The draw.** A min level above the max level, or a min BPM above the max BPM, is swapped first when both are set, and kept swapped (`resolveLR2RandomMixSettings`), as LR2 writes the swap back. Stage 1 is a chart of the key mode within the level limits whose min and max BPM lie within the BPM limits; with a BPM range set it must also keep one BPM. Stages 2+ come from one random order of the charts within the level limits and the window of the range around stage 1's max BPM (intersected with the BPM limits). A chart from a song folder an earlier stage came from is skipped, so the course can come out shorter than asked. With a favorite level, each drawn chart is replaced by the chart of its folder and key mode within the level limits nearest that level; its BPMs are not checked again. No chart for stage 1 draws nothing.
- **The course.** The draw is a course the player made, named `RANDOM MIX`, in stage 1's key mode, unranked (`release: false`, LR2's `ir = 0`). A NONSTOP draw gets the default connection (button 268) after every stage. `CourseMaker.drawRandomMix` keeps it as the newest course of its folder in place of the folder's previous draw, as LR2 deletes and re-inserts its `RANDOM MIX` row, so it has its own record and replays until the next draw. LR2 finds the previous draw by its title, so it also deletes a course the player named "RANDOM MIX"; Be-Music remembers which course is its draw instead, and a draw the player renames becomes their own course, which the next draw keeps.
- **Key mode.** `drawLR2RandomMix` takes the select key filter's key mode (`resolveLR2RandomMixKeyMode`): 7 under ALL, as LR2's `CreateRandomCourse` does. The player's RANDOM MIX bar takes the key mode from [its dialog](#the-random-mix-dialog) instead.

What LR2 leaves unknown, and how Be-Music reads it:

- LR2 draws with SQLite `random()` (the song order) and DxLib `GetRand` (the random stage count); `random` stands in for both. A draw takes it for the stage count (when random), then stage 1's order, then stages 2+'s. The order of the library's charts stands in for SQLite's row order, which breaks a favorite-level tie.
- Stages 2+ are drawn in the key mode too, as LR2's second query reads the same `mode` condition.
- LR2 keeps a favorite level per key mode (`optimumlevel_5/7/9/10/14`) but only reads the 7-key one, whatever the key mode; Be-Music has the one value and uses it for every key mode.
- LR2 passes `defaultgauge` (text 199) to its course writer, which does not write it anywhere; Be-Music has no default gauge for a draw.
- LR2 puts the first four characters of the player's password MD5 into the course hash; a browser has no password, so they stay `0`, as for any course made here.
- LR2 starts the play straight away; Be-Music shows a course's decide screen first, as it does for every course, and says so in the status line when no chart can be stage 1 (LR2 does nothing).

### The RANDOM MIX dialog

LR2 draws its RANDOM MIX by the `config.course` values alone. Be-Music asks first: deciding a RANDOM MIX bar opens a dialog (`promptRandomMixConditions`, app-play `ui/random-mix-dialog.ts`), and OK starts the mix from the charts that fit. The conditions are `RandomMixConditions` (`@be-music/player-engine/course`):

- **Keys:** one of the key modes the library has. LR2 draws in the one key mode of its select key filter, and a course is played in one lane layout (a NONSTOP mix is one stitched chart), so the dialog asks for one, EXPERT and NONSTOP alike. An earlier version let several be picked and kept stage 1's for the rest of the run: the match count then counted charts a run could not reach, and a run that drew stage 1 from a key mode with few charts came out shorter than asked. A set kept by that version is read as one key mode, 7 keys when it holds them (`normalizeRandomMixConditions`).
- **Narrow by:** a play level range (a min above the max is swapped; an empty end is no limit), or `#DIFFICULTY` (BEGINNER, NORMAL, HYPER, ANOTHER, INSANE). With **Estimate a missing #DIFFICULTY** (on by default), a chart that names none is narrowed by the difficulty the library estimates for it, as the select screen lists it (`resolveLibraryChartDifficulty`, `@be-music/player-scene-model`): from its names, else from its note count as beatoraja does (see the [BMS spec](./bms-spec.md)). Off, such a chart never fits.
- **Stages:** 1-99, or Infinity. A NONSTOP mix has 1-99 stages too, but no Infinity: it is drawn and stitched into one chart before it starts, so an Infinity kept from an EXPERT mix reads as five stages there (`resolveRandomMixCount`). An earlier version capped a NONSTOP mix at five stages.
- **Draw settings:** LR2's favorite level, BPM range and max / min BPM (buttons 260, 263-265), which Options → Course → **My courses…** sets too, and for a NONSTOP mix the connection after every stage (button 268). **Draw charts whose BPM changes** (on by default, `allowBPMChanges`) departs from LR2, which draws stage 1 only from charts that keep one BPM when a BPM range is set: on, stage 1 may change BPM, and the BPM limits and range place a chart by its max BPM (LR2 centres the range on stage 1's max BPM). Off, LR2's rules apply.

The dialog opens on what it held when it last closed, OK or not (kept with the courses in IndexedDB, `normalizeRandomMixConditions`), offers only key modes the library has, says how many charts fit, and keeps OK off while none does. The count does not read BPMs, which would mean resolving every chart: on OK, the dialog checks that a chart that fits can be stage 1 under the draw settings (`hasRandomMixFirstStage`: the BPM limits apply and, with charts whose BPM changes left out, stage 1 must keep one BPM under a BPM range), and when none can, it stays open and says so. Without that check a draw narrowed to charts that all change BPM (often the case for ANOTHER or INSANE) would start nothing when charts whose BPM changes are left out. LR2's level limits and stage count (buttons 261, 262, 266) are the dialog's now: an LR2 skin still steps and shows them, but the draw does not read them, and My courses no longer lists them.

```mermaid
flowchart TD
    bar[RANDOM MIX bar] --> dialog[Dialog]
    dialog -->|Cancel| select[Select screen]
    dialog -->|OK| pool[Charts that fit]
    pool --> run[Draw and play one run]
    run --> result[Course result]
    result --> save[Save dialog]
    save --> select
    run -->|decide screen backed out| select
```

- **The draw** (`drawRandomMixStage`) picks one stage at a time: it walks the charts that fit in a random order and takes the first that passes LR2's rules above (BPM limits, one BPM for stage 1 under a BPM range, the BPM window around stage 1 for the rest, no chart folder twice), then applies the favorite level. Each pick is uniform among the charts that pass, as LR2's one random order is; `random` is the only source of chance, so a draw is reproducible. A chart's BPMs are read only when the walk reaches it and its file hashed (a stage is keyed by MD5) only once it is drawn, so starting a mix costs the same however large the library is. Before this, deciding the bar hashed every chart file of the library and resolved every chart's tempo map at once, which froze the page on a large library.
- **Infinity:** an endless run (`CourseRun` with `endless`) has no last stage. The host draws each stage as the run reaches it (`appendStage`) and one stage ahead, which the skins list as the next one, so no stage reads as FINAL STAGE. The run ends when a stage fails or is given up. Once every chart folder of the pool has been drawn, the folders are free again (all but the last one).
- **Kept or not:** a counted run is kept as its folder's newest course, however many stages it has (see the bullets above). An earlier version kept only a run of five stages or fewer, the most an LR2 course plays; the player's courses now keep every stage. An endless run is not kept: it has no last stage. Such a run keeps no course record and saves into no replay slot, since no bar lists it; its course replay is still auto-saved and it is submitted to the Scoreboard like any run, unranked (`release: false`). Its course replay holds the stages it played, so it replays and re-simulates as a fixed course.
- **Course result:** a skin lists a course's stages in fixed rows (LR2's texts 150-154, beatoraja's strings 150-159). On a run's course result with more stages than rows, the list scrolls up one stage every two seconds until the last stage is on the bottom row, then starts again from stage 1 (`scrollCourseStages`, `@be-music/player-scene-model`), so every stage is shown in turn. The built-in skins (Synesthesia and Plain) list every stage at its usual height in the course card; stages past the card scroll up smoothly until the last one is at the bottom, rest, fade out, and fade back in at stage 1 to start over (`resolveResultCourseScroll`, `@be-music/player-skin-sdk`), instead of squeezing the rows to fit.
- **One run at a time:** a run's result leads back to the select screen, as any course's does; deciding the bar again draws a new run. The dialog once also asked how many runs to play in a row, starting the next one as the result was dismissed. Its result then could not be left for the select screen (an AUTO run's decide screen goes on by itself), so the setting was removed, and a kept `loops` is dropped as the conditions are read.

### Saving a RANDOM MIX

Once a RANDOM MIX run is over, played through or given up (ESC on an EXPERT stage, or a NONSTOP run's ESC result), and its course result is left, the select screen opens a save dialog (`promptRandomMixSave`, app-play `ui/random-mix-save-dialog.ts`). Backing out of the decide screen plays nothing and offers nothing. The dialog shows:

- **Course name:** the local date and time the run ended, `YYYY-MM-DD HH:mm` (`formatRandomMixSaveName`), which the player may change; a blank name saves under it.
- **Stages:** every stage drawn, in order, as the course result lists them: a run given up lists the stages it did not reach too. An endless run lists the stages it played.
- **Started with:** the settings the run was drawn by (the course kind, keys, level range or difficulties, stage count, the draw settings, a NONSTOP mix's connection, and whether charts whose BPM changes were drawn). They are read-only: changing them would not change the stages drawn, so they are the RANDOM MIX dialog's to change for the next run.

**Save** keeps the run's course as one of the player's own (`CourseMaker.saveRandomMix`): the draw kept as the folder's newest course is renamed and stops being the draw the next one replaces, whatever its name; an endless run's stages join the saved courses as the newest course of its kind. **Don't save** (or Escape) leaves the draw as it was, to be replaced by the next one.

```mermaid
flowchart TD
    run[RANDOM MIX run] -->|played through or given up| result[Course result]
    result --> select[Select screen]
    select --> dialog[Save dialog]
    dialog -->|Save| own[Player's own course]
    dialog -->|Don't save| draw[Draw replaced next time]
```

## Playing a course stage

A host plays a course one stage at a time, passing `PlayerOptions.course` for each: the course `kind`, the course's `gaugeSet` (its `gauge_*` constraint) and `judge` constraint (`no-good` / `no-great`), and `carryIn`, the state the previous stage left (absent for the first stage). The stage records the same object as `play.course` in its replay, so the log replays and re-simulates on its own.

The course's constraints decide how each stage plays. These rules are in `@be-music/player-engine/course`:

- `resolveCourseStageSettings` reads `PlayerOptions.course` (kind, gauge set, judge constraint) from the course;
- `resolveCourseLaneOptions` limits the lane options as beatoraja's `MusicSelector` does: `grade` turns both sides and DP FLIP off, `grade_mirror` keeps a 1P MIRROR and then plays 2P on MIRROR with FLIP on (any other pick turns them all off), and `grade_random` keeps the random family on each side;
- `isCourseHiSpeedLocked` reads `no_speed`;
- `applyCourseLongNoteConstraint` gives a stage chart that leaves its long-note mode undefined the course's `ln` / `cn` / `hcn`;
- `resolveCourseLongNoteOverride` holds the [Long Note Override](./play-options-modifiers.md#long-note-override) at AUTO in a course with one of those three constraints, so the course's kinds stand;
- an LR2 GRADE course also plays with LR2's resets (`resolveLR2GradeCoursePlaySettings`, see [LR2 `.lr2crs`](#lr2-lr2crs)).

```mermaid
flowchart LR
  s1["Stage 1<br/>gauge 100, combo 0"] -->|"results.course + gauge.final"| s2["Stage 2<br/>carryIn"]
  s2 --> s3["Stage 3<br/>carryIn"]
  s1 -. "gauge emptied" .-> f["course FAILED"]
```

### Course gauges

A course stage runs on the ruleset's course gauge, not on the single-chart gauge. The player still picks a single-chart gauge; each ruleset maps the pick onto its course line-up.

**`lr2`** (OpenLR2 `LR2f.cpp` L27707-L27790) picks the line by course kind. Every course gauge starts at 100, has no 2 % floor, is pinned at 0 once it falls below 2, and softens BAD / POOR / empty POOR damage ×0.6 below 32 %.

| Kind                   | Pick         | Gauge                         | PG / GR / GD           | BD / POOR / empty POOR                      |
| ---------------------- | ------------ | ----------------------------- | ---------------------- | ------------------------------------------- |
| grade                  | GROOVE, EASY | `GRADE`                       | +0.1 / +0.1 / +0.04    | −2 / −3 / −2                                |
| grade                  | HARD         | `GRADE-HARD`                  | +0.1 / +0.1 / +0.04    | −6 / −10 / −2, × the HARD damage multiplier |
| grade, expert, nonstop | DEATH        | `GRADE-DEATH`, `COURSE-DEATH` | 0 / 0 / 0              | −100 / −100 / 0                             |
| expert, nonstop        | GROOVE       | `COURSE`                      | +0.1 / +0.1 / +0.04    | −1.5 / −2 / −1.5                            |
| expert, nonstop        | EASY         | `COURSE-EASY`                 | +0.12 / +0.12 / +0.048 | −1.2 / −1.6 / −1.2                          |
| expert, nonstop        | HARD         | `COURSE-HARD`                 | +0.1 / +0.1 / +0.05    | −6 / −10 / −2, × the HARD damage multiplier |

P-ATTACK keeps its own gauge in every course and G-ATTACK in EXPERT and NONSTOP; in a grade course G-ATTACK plays on `GRADE`.

**`beatoraja`** plays every course on its class gauges (`GrooveGauge.create`): GROOVE and EASY map to `CLASS`, HARD to `EXCLASS`, EX-HARD and DEATH to `EXHARDCLASS`. The table set comes from the course's `gauge_*` constraint, or from the play mode when it names none (5 / 10 keys → `5k`, PMS → `9k`, 24 / 48 keys and generic keyboards → `24k`, otherwise `7k`). They start at 100 with no TOTAL modifier. **`dx`** has no published class gauge, so it uses beatoraja's.

**`plugout`** follows plugout4 -ARCADE EDITION-: expert and nonstop courses scale NORMAL and EASY damage by each stage's note count, and grade courses scale it by the gauge and then play on 24 lives once the gauge empties. Every plugout course gauge starts at 100, never recovers and clears above 0. The tables are in [ADR 0044](./adr/0044-plugout-ruleset.md#course-gauges).

lr2oraja and LR2oraja Endless Dream play courses on beatoraja's `GAUGE_LR2` class gauges with LR2's death border and damage-reduction threshold; how that compares with these rules, and why Be-Music does not follow it, is in [lr2oraja courses](./research/lr2oraja-courses.md).

### Judgment constraints

`no_good` gives GOOD the GREAT window, and `no_great` gives GREAT and GOOD the PGREAT window, on every window table (beatoraja `JudgeManager` L175-L184 sets the window rates to 0, and `JudgeWindowRule.create` widens a window narrower than the one inside it). Under these constraints a press just outside the remaining windows is a BAD. They apply under every ruleset.

### Carried state

- **Gauge**: the next stage starts at the gauge value the previous stage ended on (`results.native.gauge.final`). `resolveCourseStageStartGauge` (`@be-music/player-engine/replay`) names the course gauge and the value a stage starts on before the engine runs, so a host shows that gauge from the stage's READY phase and starts its result graph there.
- **Course combo**: each stage keeps its own combo and max combo, as LR2 and beatoraja do, plus a course-wide combo that runs across stages and breaks where the stage combo breaks (`PlayerSummary.course`, `results.*.course`). The next stage carries in that combo and the course max combo.

### Ending on failure

A survival gauge that empties ends the play there (`PlayerOptions.endOnFailure`, default `true`), so a course stage ends the moment its gauge empties, and the course is failed. The judgment that emptied the gauge is the last one counted.

A stage given up with ESC does not clear, and what follows is the course gauge's own rule, as the stage failure rule is (`courseGoesOnAfterGivingUp`; a gauge of another source keeps its source's rule, #1171). LR2 and beatoraja differ here:

| Course gauge                                                        | After a stage given up                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LR2                                                                 | Goes on to the next stage, starting from the gauge the stage was given up at, while the gauge is at 2 % or more and the stage judged a GOOD or better (`LR2body.exe`). The course lamp is FAILED in the end, since a stage was left unplayed. Otherwise the run ends there. |
| beatoraja's class gauges (and DX Mode's courses, which run on them) | Ends the run as a failed one: `BMSPlayer.stopPlay` fails the stage and fills its gauge log with 0 to the chart's end, and `MusicResult` ends a course whose gauge stands at 0 or less [V].                                                                                  |
| plugout                                                             | Ends the run as a failed one. plugout leaves nothing to follow; this is Be-Music's choice.                                                                                                                                                                                  |

An endless run (RANDOM MIX drawn one stage at a time) always ends on a stage given up, since ESC is how its player stops it. Under an LR2 gauge, a stage given up that judged a GOOD or better shows its result as FAILED first, as `LR2body.exe` does, whether the run goes on or ends there (`givenUpCourseStageShowsResult`); **Skip stage results** skips it, as it skips any stage result. Under any other gauge, and for a stage with no GOOD or better, no stage result shows: the next stage, or the course result, follows at once. Showing none under beatoraja's gauges is Be-Music's narrower choice, since only LR2's screen flow has been checked. Where LR2 returns to the select screen without saving (a stage with no GOOD or better judged), Be-Music ends the run and keeps it as a failed one, as it keeps every play it does not leave to AUTO or a replay.

```mermaid
flowchart TD
  esc(["ESC on a course stage"]) --> source{"course gauge's source"}
  source -- "LR2" --> judged{"GOOD or better judged"}
  source -- "class gauges, plugout" --> fail["course result: FAILED"]
  judged -- "yes" --> stage["stage result: FAILED"]
  judged -- "no" --> fail
  stage --> holds{"gauge at 2 % or more,\na stage left"}
  holds -- "yes" --> next["next stage, from the gauge left"]
  holds -- "no" --> fail
  next --> lamp["course lamp FAILED at the end"]
```

Pressing ESC after every note has been judged finishes the stage and continues the course, as in beatoraja’s `BMSPlayer.stopPlay`. For NONSTOP, this applies after the last note of the last stage.

A course stage cannot be ranked as a single-chart play: `checkReplayEligibility` marks it `unranked` as `course-stage`, and the Scoreboard stores such a play without ranking it.

### The course run

`CourseRun` (`@be-music/player-engine/course`) is one run of an EXPERT or GRADE course; a NONSTOP course is played as one stitched chart instead ([NONSTOP courses](#nonstop-courses)). A host gives it the course definition and each stage's chart: its own entries (a song entry, a chart file), anything with a `chart` and a `chartPath`, which it hands back with the chart as the course plays it. The run is runtime-neutral, so every host plays courses by the same rules.

```mermaid
stateDiagram-v2
    [*] --> Stage: nextStage
    Stage --> Stage: recordStage (goes on)
    Stage --> Over: recordStage (gauge empty or last stage)
    Stage --> Stage: giveUp (goes on)
    Stage --> Over: giveUp (ends run)
    Over --> [*]: buildReplay
```

- `nextStage` plans the next stage: its chart with the course's long-note constraint applied, `PlayerOptions.course` with the carry-in, and whether the hi-speed is locked. `playSettings` gives the settings it plays with in place of the player's picks (`resolveCourseStagePlaySettings`: the lane options the course allows, then an LR2 GRADE course's resets).
- `recordStage` records a stage's replay and says whether the run goes on (`goesOnAfter` asks first); `giveUp` records a stage given up with ESC as failed and returns whether the run goes on (`goesOnAfterGivingUp` asks first).
- `playSeconds` adds up the stages' play time in seconds of play, which is not chart time at another tempo (`chartToPlaySeconds`); a stage given up counts up to where it was left (`resolveGivenUpPlaySeconds`). `stageExtras` keeps what the host kept of each stage, such as its result graphs.
- `buildReplay` writes the course replay: the stages played, then every stage never reached with its chart facts, its file hashes and its chart fingerprint.

A course replay plays back through the same run: the browser player rebuilds the course from the log and the charts found (`courseFromReplay`), and each stage plays its recorded replay and records it on the run in place of the live play's, which records none. The run stops where the recorded run stopped, and nothing is kept. See [Replay — Playing a course replay back](./replay.md#playing-a-course-replay-back).

### The course result

The course result sums the stages (see [Replay — Course replays](./replay.md#course-replays)), then:

- **Lamp**: FAILED when a stage ended with its gauge empty or a stage was never reached. A FULL COMBO when the course max combo covers every note of the course (Σ notes == course max combo, as LR2 and beatoraja check; a stage with `#CONDITIONAL` blocks counts [the notes it played](./research/kaleidbeat-extensions.md#conditional)), a PERFECT without a GOOD and a MAX with only PGREATs, capped at LR2's and DX Mode's FULL COMBO and plugout's PERFECT. Otherwise the gauge's lamp: LR2 follows the player's pick (EASY → EASY; HARD, P-ATTACK and G-ATTACK → HARD; else NORMAL: LR2 awards HARD only for its HARD-family gauges, so a DEATH clear is NORMAL, LR2body.exe `CheckCourseClear`); beatoraja and DX Mode follow the class gauge (`CLASS` NORMAL, `EXCLASS` HARD, `EXHARDCLASS` EX-HARD), and plugout its own gauge. LR2 resets EASY and G-ATTACK to GROOVE when a GRADE course starts, so there they clear NORMAL. On LR2's course gauges a run that ends at exactly `2%` clears only with a full combo.
- **BP** (`missCount`): BADs, POORs and empty POORs (LR2 adds an empty POOR to its POOR count, so its BP includes them too), plus every note the run never judged, the unreached stages included (LR2 `CheckCourseClear`, beatoraja `MusicResult`). A stage with `#CONDITIONAL` blocks leaves the unjudged notes of the branches it took, and an LR2 course clears only when it leaves none.
- **Trophy** (beatoraja `GradeBar.getTrophy`): on a cleared course, the last trophy with `missRate` ≥ BP × 100 / notes and `scoreRate` ≤ EX-SCORE × 100 / (2 × notes).

The lamp and BP are the course rule and BP of the vocabulary every play is lamped with (`resolveCourseClearLamp`, `resolveMissCount` in `@be-music/player-engine/ruleset`). A host keeps a run's best record under the judge ruleset it was played on (`resolveCoursePlayedRuleset`; a run whose stages differ keeps none), by the rules of `@be-music/player-engine/records`: `courseRunRecordPlay` reads what the run contributes, `courseRunKeepsRecord` refuses auto-played runs, runs at another tempo, runs with an assisted stage ([ADR 0031](./adr/0031-assist-record-policy.md)) and runs whose bmson TOTAL 0 stopped recovery ([ADR 0030](./adr/0030-bmson-zero-total.md)), and `mergeCourseStageRecord` folds an EXPERT / GRADE stage into its chart's record as LR2 does (the best EX score, max combo and BP, and a FULL COMBO or better lamp, but no clear lamp or play count).

Stitch version 3 also promotes BMS-only courses containing CN/HCN to internal bmson so each long note retains its stage mode. This covers both explicit LNMODE and HDX LONGMODE. Historical stitch versions preserve their earlier BMS interpretation. See [ADR 0027](./adr/0027-hdx-long-note-modes.md).

## The player's dan rank

Be-Music keeps the player's **dan rank**: the highest dan they have cleared a GRADE course of, one per judge ruleset and key mode. LR2 keeps one dan per key mode too (`grade_7` … `grade_9`), but neither LR2 nor beatoraja ever sets one from a course clear or shows one on a skin, so how a course maps to a dan is Be-Music's own. See [Research — player dan rank](./research/dan-rank.md) for the sources.

```mermaid
flowchart TD
  run["Course run ends"] --> keeps{"Keeps a best record?"}
  keeps -->|no| none["No rank"]
  keeps -->|yes| grade{"GRADE and cleared?"}
  grade -->|no| none
  grade -->|yes| name{"Name names a dan?"}
  name -->|no| none
  name -->|yes| mode{"Key mode known?"}
  mode -->|no| none
  mode -->|yes| keep["Keep the higher rank<br/>(ruleset, key mode)"]
```

- **Which runs count.** A run that keeps a best record (`resolveCourseBestRecordUpdate`: not auto-played, not at another tempo, no assisted stage, every stage judged under one ruleset), of a GRADE course, cleared (any lamp but FAILED). An EXPERT or NONSTOP course certifies nothing, whatever it is named.
- **Which dan.** Read from the course name (`resolveCourseDanRank` in `@be-music/player-engine/records`), after NFKC normalisation: Overjoy; 発狂 (or `insane`) with 皆伝 or a dan; 皆伝; 中伝; a dan (`初段`, `七段`, `7段`, `7th dan`); a kyu (`十級`, `1st kyu`). 段位 (as in 段位認定) is not a dan. A name that names none certifies nothing.
- **Custom courses.** Dan rank is local progression inferred from the title. Course provenance and certification are unverified. Two GRADE courses that match the same rank both contribute to that ruleset and key mode. If a title contains several rank markers, the recognition order above applies.
- **The ladder** (`DAN_RANKS`), lowest first: 十級 … 一級, 初段 … 十段, 中伝, 皆伝, 発狂初段 … 発狂十段, 発狂皆伝, Overjoy. A higher rank replaces a lower one; a lower clear leaves the rank alone.
- **Key mode.** The one the course names (LR2 `line`, a table's `mode`), else the one all its stages' charts share (`resolveDanCourseKeyMode`). A course whose stages differ keeps no rank.
- **New plays only.** Ranks come from runs played from now on; course records kept before are not read back into ranks.

The web player stores the ranks in `localStorage` (`be-music.dan-ranks`, keyed `<ruleset>:<keyMode>`); a missing or unreadable store reads as no rank. Be-Music Skins get them as `frame.danRanks` on the select screen, and the built-in Plain skin shows them in its header (`7K 七段 · 14K 初段`). No LR2 op or beatoraja property shows a dan, so LR2 and beatoraja themes show none.
