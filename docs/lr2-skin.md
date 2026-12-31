[Japanese version](./lr2-skin.ja.md)

# LR2 skin implementation notes

This document summarizes the current `@be-music/skin-lr2` implementation.
The package parses Lunatic Rave 2 skin files into renderer-independent data structures; PixiJS rendering belongs to `@be-music/player-browser`, and CLI/TUI rendering belongs to `@be-music/player-terminal`, which does not consume LR2 skins.

## Scope

- `@be-music/skin-lr2` reads `.lr2skin` CSV files for select, decide, play, result and course-result scenes.
- The package resolves theme assets from dropped folders or in-memory file maps, including case-insensitive paths, wildcard file references, TGA and DDS images, and DXA archives.
- The package keeps skin timing, op conditions, source rectangles, destination keyframes, and scene-specific element groups in plain TypeScript objects.
- The package does not create PixiJS objects, WebAudio nodes, or browser DOM UI.

## Scene model

Skin kind comes from the skin's `#INFORMATION` type, falling back to the skin path and scene directory when it declares none.
Play skins are grouped by variant so the browser player can choose the layout that matches the chart:

- `5`
- `7`
- `9`
- `10`
- `14`
- `7-battle` / `5-battle` (LR2's BATTLE play skins, `#INFORMATION` types 12 / 13)
- `fp` (a FOOTPEDAL play skin, `#INFORMATION` type 19; see [KaleidBeat extensions](./research/kaleidbeat-extensions.md))

A battle mode plays on the converted chart's skin (`pickLR2PlaySkinVariant` with the battle mode): a two-player BATTLE of a 5/7KEY chart on the BATTLE play skin (a 5KEY BATTLE takes the 7KEY one, as LR2 does), or on a DP skin when the theme has none; D-BATTLE and SP TO DP on the doubled chart's DP skin, and SP TO DP on a DP or 9KEY chart on the merged chart's SP skin. A BATTLE play skin is loaded only from a theme that declares one, and never stands in for another key mode. LR2's 9KEY BATTLE skin (type 14) is not loaded: LR2 offers no 9KEY BATTLE.

LR2 never shipped keyboard-mode play skins, so `24` / `48` KEY charts borrow a `7` / `14` play skin (`PLAY_SKIN_FALLBACKS` in `play-skin.ts`): the skin supplies the frame, gauge, and judge graphics, and the lanes fall back to the host's playfield.

The parser keeps select, decide, play, result and course-result data in one `LR2Skin` shape.
Consumers read only the fields that make sense for their scene.

## HD coordinate space and resources

The browser gameplay view uses the skin's authored canvas for every layer, including notes, measure lines, BGA, covers and effects, and letterboxes that canvas once at the viewport. HD skins no longer pass through a fixed 640×480 gameplay stage. Scroll distance and replay-visible time use the same canvas scale.

`#RESOLUTION,0` / `1` / `2` / `3` select 640×480 / 1280×720 / 1920×1080 / 3840×2160. The explicit `#RESOLUTION,width,height` extension also works, and so does the size OpenLR2 reads from an `#INFORMATION` row (`#INFORMATION,type,title,maker,thumbnail,,width,height`, at least 640×480, both columns given); of the two, the later row decides. Both count only in the `.lr2skin` file itself, as in OpenLR2 and beatoraja: a size in an included file is ignored. An empty trailing height still selects the indexed form. Missing or invalid declarations leave coordinate-based detection enabled unless an earlier valid declaration already set the canvas. A standard canvas that the skin's full-screen destinations (backgrounds, movies and fades at the origin) cover exactly decides at once, so a 640×480 skin whose panels slide in from far outside keeps its canvas. A skin without either a declaration or HD coordinates retains 640×480. `#INFORMATION` play types are 0=7KEY, 1=5KEY, 2=14KEY, 3=10KEY, 4=9KEY, 12=7KEY BATTLE, 13=5KEY BATTLE and 19=FOOTPEDAL; parse-time key-mode conditions follow the selected skin.

Asset and bitmap-font lookup prefer the longest matching directory suffix, so a standalone `LITONE4/` distribution can retain its original `LR2files/Theme/LITONE4/…` references without confusing Play and Result assets with identical filenames. DXA expansion remains automatic.

`#IMAGE,CONTINUE` and `#LR2FONT,CONTINUE` inherit the previous scene's resource at the same index. `LR2Skin.resources` contains the effective image/font slots; pass them as `LoadLR2SkinOptions.resources` when parsing the next scene. The theme loader seeds Select → Decide → Play → Result → CourseResult, parsing play variants independently. Applications that change skin combinations or variants can supply the actual previous scene's resources to `loadSkin`.

Skins for LR2 patched to an HD (1280×720) or FHD (1920×1080) screen draw as they do there: such a patch enlarges LR2's screen, its pointer range and the readme's scroll range, and leaves every coordinate, source and font size of the skin in screen pixels. These skins declare no size, since the patched LR2 has only one, which is why the canvas is detected. The canvas found as the skin loads stays when a scene reads the skin again for its state (`readLR2SkinForState`), and only a declaration that state reads changes it.

A play differs in one point. LR2 moves notes by the same number of pixels per millisecond on every screen, so on a patched LR2 the same HI-SPEED takes 1.5 (HD) or 2.25 (FHD) times as long to cross the screen. Be-Music scales the distance by the canvas height, as if the screen were 480 pixels high, so a HI-SPEED shows a note for the same time on every LR2 skin, and the player's setting, the display time and the replay's view hold when the skin changes.

The supplied LITONE4 (1080p) and WMIX_HD_set_0321 distributions provide 1920×1080 and 1280×720 layouts respectively. Their files remain external to this repository. Full third-party skin behavior still depends on the implemented LR2 directives and runtime features.

## Reading a skin

LR2 reads a skin each time its scene starts and evaluates its `#IF` / `#ELSEIF` rows on the state of that moment. The theme loader parses each skin once, before any scene is known, and records every op the rows tested. `readLR2SkinForState(skin, ops)` reads the skin again for the ops that hold as a scene starts, and returns the loaded skin when each tested op still has the value it was read with. The decide, play, result and select hosts read their skin this way before they build the view (`view/lr2/scene-skin.ts`), so the options, the chart, the course and the result decide a skin's elements, timing and images as they do in LR2.

Inside nested blocks only the innermost `#IF` counts [V] (OpenLR2 `LR2_skinload.cpp`, `ReadSkin`): the block of an `#IF` that holds is read even where the block around it is not. Skins rely on it by setting one `#IF` after another without an `#ENDIF`.

- A condition whose op is negated (`!160`, or -160) never holds in LR2. beatoraja negates it. Each reading follows the skin's [dialect](#skins-written-for-beatoraja).
- `#CUSTOMFILE` takes the file its default names, else the first file its pattern matches in name order, leaving out `.txt` files as LR2 does. `RANDOM` draws one of the matching files each time a screen starts.
- `#TRANSCOLOR` (also under LR2's misspelt names) names the transparent colour, green by default. It applies only to pictures without an alpha channel of their own. A skin written for beatoraja has none.
- `#FLIPSIDE` in the skin file itself, not in a file it includes, swaps the two players' halves once the whole skin is read: gauges, judgments, combos, notes, lines, scratch sides and the ids that stand for one player. LR2 leaves the mine and autoplay pictures where they are, which then disagree with the notes around them; Be-Music moves them too.

## A player's options, files and offsets

Be-Music Play offers what a skin declares with `#CUSTOMOPTION`, `#CUSTOMFILE` and, on a skin written for beatoraja, `#CUSTOMOFFSET` in the pane that beatoraja skins use. On the select screen a Screen list says which of the theme's skins the pane sets: select, decide, each play layout, result or course result, with a file that serves several screens listed once. During a play the pane shows the play skin's. A pick for the select or play skin shows at once, and one for the decide or result skin the next time that screen opens. A skin with nothing to pick has no pane.

- `readLR2SkinWithConfig` reads a skin with the player's `LR2SkinConfig`, and `LR2Skin.config` holds the one it was read with. The application keeps the picks per skin file by the entry's name (`be-music.lr2-skin-config` in `localStorage`), where LR2 keeps an index, so entries of one name share a pick.
- Every `#CUSTOMFILE` offers "(auto)", which is the skin's own default, and `RANDOM`. A `#CUSTOMOPTION` has no random choice, as in LR2.
- The options beatoraja adds to every play skin follow `#CUSTOMOPTION_ADDITION_SETTING`. BGA Size, Ghost and Score Graph go by Be-Music's own play options, and the pane offers Judge Detail (ops 1997-1999).

## Destination controls and play feedback

LR2 draws every element in the order the skin declares it, whatever its kind. The views keep that order: the bars and the parts of each bar, the gauge, judgments and combos, the notes and the BGA all take their place among the images. A destination's ops (`op1`-`op3`) decide whether an image, button, number, text, bar graph, slider, mouse-over image or the BGA is drawn. LR2 does not read them on the other kinds — judgments, gauges, lines, the bar list and the result graphs — and skins leave stray values there, so the parser drops them.

The `blend` column is DxLib's `DX_BLENDMODE_*`: 0 opaque (the row's alpha ignored), 1 normal, 2 add, 3 subtract, 4 multiply, 5 subtract from the source, 9 the source over the inverted destination, 10 the inverted source and 11 multiply by the source's alpha. A `#SRC_*` with the black or white special graphic draws a plain rectangle.

The `filter` column samples an image by its nearest pixel at 0 and bilinearly at any other value, by the row in force. Notes, mines, measure lines and the judge line always take the nearest pixel, and a long note's body follows its `#DST_NOTE`. On a skin written for beatoraja the first row that has a filter decides for the whole element, notes take the nearest pixel, and lines are filtered. Text of a system font is drawn at the resolution of the screen, whatever the column says.

The first `#DST_*` row sets the element's loop point, timer and display conditions, including the turntable marker. Later rows animate geometry, color and opacity; explicit zeroes in their control columns do not reset the first row's controls. This keeps spdframe's intro frames from replaying and prevents lane frames and loading overlays from blinking during play.

`LR2PlayFrame.judgments` optionally supplies each side's latest judgment. `resolveLR2PlayState` exposes ops 241–246 and 261–266 for judgment-colored lasers such as LITONE4's. The browser view connects key-on timers 100–119 and key-off timers 120–139, switching to an authored release animation when the key comes up. Measure lines use their authored offset from the note timing origin. A long note missed at its head or let go early draws at half opacity until it goes, as in LR2. `#SCRATCHSIDE` and the skin's type place a 5 KEYS chart's lanes on a skin with seven keys.

Bitmap fonts can mix TGA, DDS and browser-supported image sheets. PNG sheets use the shared byte decoder so extensionless blob URLs do not prevent them from loading; a character the font has no image for is drawn as `?`, as in LR2.

When a requested key mode is absent, discovery prefers an SP skin for SP charts and a DP skin for DP charts before borrowing the opposite layout. spdframe uses a 640×480 canvas; WMIX_HD uses 1280×720 and the supplied LITONE4 uses 1920×1080. These distributions are local compatibility inputs and are not bundled with Be-Music.

## Skins written for beatoraja

beatoraja reads LR2's CSV skins with commands and columns of its own. A skin that uses one of its commands (`#CUSTOMOFFSET`, `#SRC_GROOVEGAUGE_EX`, `#SRC_NOWJUDGE_3P`, `#DST_NOTE2`, …) was written for beatoraja, and `LR2Skin.dialect` is then `'beatoraja'`. Such a skin differs from an LR2 one in these ways:

- **Conditions**: a negated op holds while the op does not. Op 1997 (beatoraja's judge detail off) holds as the skin is read, unless the player picks Judge Detail.
- **Destinations**: blend 0 honours the row's alpha, an angle turns the other way, and column 21 and those after it name offsets, all of which apply, instead of LR2's fourth op. The turntable turns by offsets 1 and 2. `#CUSTOMOFFSET` gives `LR2Skin.customOffsets`, whose values the player sets; "All offset" (10) applies on the play screen alone.
- **Covers and LIFT**: `#SRC_HIDDEN` and `#SRC_LIFT` draw with their disappear line. LIFT raises the judgment line, the measure lines, the notes, the bombs, the judgments and the combo. A skin without a cover picture keeps Be-Music's own SUDDEN+ / HIDDEN+ cover, but Be-Music paints no LIFT cover of its own.
- **Notes**: a note is as large as its `#DST_NOTE`. With `#DST_NOTE2`, a note missed or judged BAD waits on the line until the late window ends and then falls to that `y` at the speed of hi-speed 1; a better judgment removes the note at once. `#DST_NOTE_EXPANSION_RATE` makes the notes grow on the beat. `#SRC_LINE` indices 2 / 3 are the tempo lines, 4 / 5 the stop lines and 6 / 7 the time lines, which Be-Music reads but does not draw. A tempo or stop line the skin leaves out is made from its measure line, in beatoraja's colours; without a measure line, Be-Music's own marker stands in.
- **PMS characters**: `#SRC_PM_CHARA_*` and `#DST_PM_CHARA_*` draw from the character folder the skin names, through the code the JSON skins use.
- **Image sets and number ranges**: `#IMAGESET` with `#SRC_IMAGESET` shows the image its ref picks. `#SRC_SLIDER_REFNUMBER` and `#SRC_BARGRAPH_REFNUMBER` place a number between the two ends of the row.
- **Song list**: `#SRC_BAR_LABEL` marks long notes, `#RANDOM` and mines, `#SRC_BAR_TROPHY` a course's trophy, and `#SRC_BAR_GRAPH` how a folder's lamps or ranks are spread. `#SRC_BAR_TITLE` takes beatoraja's indices 0-10. `#SRC_BAR_MY_LAMP` and `#SRC_BAR_LAMP` stand in for each other where a skin lacks one, as in beatoraja 0.9.0 (0.8.9 draws no lamp then), and a folder shows the lamp of its worst chart.
- **Timing**: on a skin with `#FINISHMARGIN`, a play ends five seconds after the last note plus that margin; without it, the play ends as on an LR2 skin, where beatoraja still waits the five seconds. `#JUDGETIMER` says which judgments start the bomb. On the result the timers of the graphs start at once, and the record update shows at once on a course result or when the second column of `#STARTINPUT` is 0. `#FLIPSIDE` acts in the BATTLE types (12 and 13) alone.
- **Digits**: the two columns after a number's digits are the zero padding and the space between digits. A combo's sets are the rows of its sheet, and a combo aligned left is centred.
- **Gauge**: `#SRC_GROOVEGAUGE` and `#SRC_GROOVEGAUGE_EX` carry the number of parts and the animation. The `_EX` sheet has cells of its own for the EX-HARD and HAZARD gauges. `#SRC_GAUGECHART_*` draws beatoraja's gauge graph with its coloured areas on the result.
- **Judgments**: index 6 of `#SRC_NOWJUDGE_*` is the PERFECT of a full gauge. A 9-key skin may declare two or three places for its one player, each showing the judgments of its share of the lanes. The places run on timers 46, 47 and 247 and their combos on 446-448. Timers 348-352 start as the score passes A, AA, AAA, the best score and the target's.
- **Buttons**: the `length` column of `#SRC_BUTTON` splits the sheet into that many states, and the remaining cells of each state animate over `cycle`.
- **Ids**: a number or a button beatoraja knows reads what beatoraja shows for it, and LR2 answers the rest, since the two give some ids different meanings (number 71 is LR2's best EX score and the play's own on beatoraja's result). For ops, LR2 answers the ones that mean the same in both. beatoraja answers the ones only it has and the shared ones it lights by a rule of its own: whether the play may better the record (60-62), the ranks (200-207, 220-227, 300-308, 340-347), the gauge's range (230-240), the lane cover (270 and 271), the record from before the run (320-335, where a first play beats a record of rank F), the target (352-354), the ranking and the rival (600-608, 624 and 625) and 400, which is CONSTANT (LR2's 401 and 402 never hold). Texts ask LR2 first. `view/lr2/dialect-state.ts` puts the two together with `@be-music/skin-beatoraja`'s state. [bmz-player's ids](./beatoraja-skin.md#bmz-players-ids) come with beatoraja's on the decide, play and result screens.
- **Clicks**: a button changes the option beatoraja gives it, plays a replay slot or opens the skin settings. Of the sliders, the song list and the three volumes can be dragged, since beatoraja sets no play option from one.
- **Graphs over the chart**: `#SRC_NOTECHART(_1P)` (the notes, or the judgments and their timing), `#SRC_BPMCHART`, `#SRC_TIMING_1P` (the hit error meter) and `#SRC_TIMINGCHART_1P` (how the timings are spread) are `LR2Skin.beatorajaCharts`. The graph's size comes from its source row, and the `y` of its destination is its bottom edge. The renderers of the beatoraja screens draw them on the select, play and result screens (`view/lr2/dialect-charts.ts`). beatoraja reads `#SRC_NOTECHART` on the select screen and `#SRC_NOTECHART_1P` on the others; either name works on all three here.

## Courses

LR2 has a scene of its own for the result of a whole course: `#INFORMATION` type 15, conventionally under `CourseResult/`. `loadLR2ThemeSkinsFromFiles` loads it as `courseResultSkin`, along with the course-result jingles. A `result` lookup never picks it.

LR2 finds its BGM and system sounds through the sound set, `LR2files/Sound/*.lr2ss`, which names each file: the stock `lr2.lr2ss` maps `#COURSECLEAR` / `#COURSEFAIL` to `Sound/lr2/course_clear.wav` / `course_fail.wav`. `loadLR2ThemeSkinsFromFiles` reads the dropped sound set (`lr2.lr2ss` first) for the select / decide BGM, the clear / fail / course jingles and the cursor, folder and option sounds, filling a `*` folder with its `#CUSTOMFILE` default and taking another audio extension when the named file is missing. Without a sound set, or when it names no file (or the named file is not in the drop), it looks the stem up under `Sound/lr2/` (`course_clear` or `courseclear` for the course jingles), and the select / decide BGM under a `BGM/` folder. The generic `result` jingle has no sound-set command and always comes from `Sound/lr2/`.

An `#IF` block can test the course being played, since LR2 [reads a skin as its scene starts](#reading-a-skin). The course ops (OpenLR2 `LR2f.cpp` L5403-L5444):

| Op              | `LR2_OP`                                            | Meaning                                           |
| --------------- | --------------------------------------------------- | ------------------------------------------------- |
| 280-288         | `COURSE_STAGE1`-`COURSE_STAGE9`                     | Stage 1-9 is played and is not the last one       |
| 289             | `COURSE_STAGE_FINAL`                                | The last stage                                    |
| 290             | `COURSE`                                            | A course: the selected bar, or the running course |
| 291 / 292 / 293 | `COURSE_NONSTOP` / `COURSE_EXPERT` / `COURSE_GRADE` | Its kind: NONSTOP / EXPERT / GRADE                |

The hosts read the decide, play and result skins for the course they are passed, so an application does nothing for a course stage. `LR2ThemeSkins.loadSkin({ kind, playVariant, parseOps })` still parses one skin of a theme with extra ops held true (`LoadLR2SkinOptions.parseOps`), and `pickLR2PlaySkinVariant` names the play-skin variant a chart plays on.

The values a course skin reads (numbers 250-259, texts 150-170, the course combo on 104 / 105) are scene state: [`@be-music/skin-lr2/state`](#scene-state) resolves them from the course's `CourseView`, which the host builds (`resolveCourseView`, `@be-music/player-scene-model`) and hands to `@be-music/player-browser`'s scenes. See [Courses and dan certification](./player-browser.md#courses-and-dan-certification).

We have found no reference for what LR2 shows of the course's record and of a target on a course's result. A skin written for LR2 therefore reads no record there (0), and no target on the result of an EXPERT / GRADE course. A NONSTOP run is shown as one play and has a target. A skin of beatoraja's dialect shows both on every course result, as beatoraja does.

## Id tables

A skin refers to the engine's state by number: the ops of a `#DST_*` row or an `#IF`, the `timer` it runs on, the `num` of a `#SRC_NUMBER`, the `st` of a `#SRC_TEXT`, the `type` of a `#SRC_BUTTON` or `#SRC_SLIDER`, the index of a `#SRC_BAR_BODY` or `#SRC_BAR_LAMP`, and the `gr` of a runtime-bound image. `@be-music/skin-lr2/ids` names them in one table per kind, each entry documented with what it means and, by its section, the screen that sets or reads it:

| Table                                 | Names                 | Sections                                                                                                                                                     |
| ------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LR2_OP`                              | ops (`dst_option`)    | selected bar, play options, loading and replay, result outcome, best record, chart, running rank / gauge / judgement, courses, result ranks, making a course |
| `LR2_TIMER`                           | `timer`               | every scene, select (bar list, panels, course maker, database, ranking), play (ready, gauge, judge, full combo, lane banks, rhythm, last note), result       |
| `LR2_NUM`                             | `#SRC_NUMBER` `num`   | options and clock, player totals, selected chart, running score, result before / after, course stage levels                                                  |
| `LR2_TEXT`                            | `#SRC_TEXT` `st`      | song info, search word, skin, option panel labels, courses                                                                                                   |
| `LR2_BUTTON`                          | `#SRC_BUTTON` `type`  | panels, bar list and play, play options, making courses                                                                                                      |
| `LR2_SLIDER`                          | `#SRC_SLIDER` `type`  | bar-list position, hi-speed, lane cover, play progress, skin settings, ranking, equalizer, volume, effects, pitch, OpenLR2's LIFT                            |
| `LR2_BARGRAPH`                        | `#SRC_BARGRAPH` type  | progress, loading, levels, score graph, each player's counts, the best record's, OpenLR2's FAST / SLOW shares                                                |
| `LR2_BAR_BODY` / `LR2_BAR_BODY_KINDS` | `#SRC_BAR_BODY` index | each bar kind and the parsed `LR2BarBodyKind`                                                                                                                |
| `LR2_BAR_LAMP` / `LR2_BAR_LAMP_KINDS` | `#SRC_BAR_LAMP` index | each clear lamp and the parsed `LR2BarLampKind`; the lamp ops 100-105 follow the same order                                                                  |
| `LR2_GR`                              | `gr`                  | the images LR2 binds at run time (STAGEFILE, BACKBMP, BANNER, skin thumbnail, black, white)                                                                  |

A short range is named id by id (course stages 280-289, the panel ops 20-29 and panel buttons 1-9, NONSTOP connections). A long one keeps its first id: a lane bank (`LR2_TIMER.BOMB_1P`, `LN_HOLD_1P`, `KEY_ON_1P`, `KEY_OFF_1P` and their 2P banks) is the scratch timer, with key N at `+ N` for the `LR2_LANE_TIMER_BANK_SIZE` lanes; `LR2_OP.COURSE_STAGES_OVER + N`, `COURSE_SONGS_ADDED + N` and `COURSE_STAGE_DIFFICULTY + 10 × i + difficulty` are the course-maker and stage-difficulty ops.

The numbers follow the stock skin's documentation and OpenLR2, and `LR2body.exe` where they disagree: 292 is EXPERT and 293 GRADE (the stock documentation swaps them). Op 571 lights only while a course is being made, as intended; in the binary it falls through to 572 and lights either way.

Where the stock documentation is unclear, OpenLR2's `LR2_skinobject.cpp` (`GetOptionFlag_dst`, `SetObjectValue_Num`) and `ProcS_Select` decide: op 20 lights while no option panel is open and 21-29 while panel 1-9 is, op 53 is EXTRA MODE, number 102 is the running score rate over the notes judged so far and 115 the rate over every note, and texts 16 / 26 are the chart's tag in LR2's song database (`LR2_TEXT.TAG`; beatoraja draws the full artist there).

The ids [#430](https://github.com/nulltask/be-music/issues/430) named with less confidence were checked against the same sources, with `SaveResult` and `ProcI_Result`:

- Op 1 lights on a folder bar (LR2's folders, level folders and custom folders). Op 34 is GHOST off, and holds while the judge is automatic as well; Be-Music has no ghost, so it always holds. Ops 400-402 are the key-config screen's page (7 / 14, 9, 5 / 10 KEYS), which stays set on the screens after it. Op 999 is a `#CUSTOMOPTION` op like 900-998.
- Number 12 is the judge timing, 13 the target's rate and 14 / 15 each side's lane cover; OpenLR2 adds 295 / 418 (the lane arrangement as digits), 301 (the gauge's `#TOTAL`) and 421 / 422 (LIFT). Numbers 57-59 are the master, key sound and BGM volumes in percent. Numbers 212-218 are the internet ranking's lamp counts in LR2, and OpenLR2 shows the play's FAST and SLOW hits, combo breaks and notes judged there (an empty POOR or a mine hit is neither a break nor a note). A skin that also draws the shares beside the counts (211-219, odd) gets the ranking's, any other the play's (`showsLR2RankingCounts`).
- Ops 200-207 rank the EX score over the notes judged so far, `exscore × 9 / (notes judged × 2)`, and none holds before the first note is judged.
- Numbers 38-41 are the player's running combo across plays, its longest run, LR2's trial level (its ladder of play missions) and the step below it; 92-94 are the internet ranking's place, players and clear rate; 150-153 are the best record's and the target's EX score at this point of the play, LR2's pacemakers, and the EX score less each.
- Numbers 109 and 154 are the distance to the next DJ Rank: the EX score less the next rank's border over every note, `floor(notes × 2 × (rank + 1) / 9)`. They read negative until the border is reached, F counts down to E, and AAA to the maximum.
- The best record's rates (73, 85-89) are whole percents, truncated.
- Texts 20-29 are the fields LR2's tag editor edits: 20-28 repeat 10-18 on every screen but the result, where LR2 reuses text 20 for the internet ranking's message. Texts 18 / 28 are the `#DIFFICULTY` number (0-5), which the ops 150-155 name. Text 29 is LR2's ex level, a level a player sets in its song database; LR2 sets texts 10-29 on the select screen and keeps them through decide, play and result.

beatoraja keeps LR2's numbers for its LR2-compatible ids, so `@be-music/skin-beatoraja` takes those from these tables under its own names (`BEATORAJA_OP.FOLDERBAR` is `LR2_OP.FOLDER_BAR`, `TIMER_READY` is `LR2_TIMER.READY`) and numbers only beatoraja's own ids. A few LR2 ids mean something else to beatoraja, which its own table names: number 92 is the main BPM (`BEATORAJA_NUM.MAINBPM`) and op 400 the CONSTANT option (`BEATORAJA_OP.CONSTANT`), and beatoraja defines no numbers 38-41 or 93-94 and no texts 17-29. The parser's parse-time ops and `@be-music/player-browser`'s LR2 family views (`view/lr2/`) use the tables too.

Not named here: ops 900-999 (the skin's own `#CUSTOMOPTION`s) and the small enums of the `#DST_*` fields (`blend`, `center`, `acc`), which `skin/lr2/blend.ts` and `skin/lr2/render.ts` map where they read them.

## Scene state

`@be-music/skin-lr2/state` maps the scene models of `@be-music/player-scene-model` ([Scene models](./scene-model.md)) to the [id tables](#id-tables): for each screen, which ops hold, which value each number and text draws and where each slider sits (an `LR2SceneState`; the select screen's `LR2SelectState` adds the cell each button draws), which timers a moment of the select or play screen starts and stops (an `LR2TimerUpdate`: each timer with the time it starts at, and the timers that stop), and which timers run on a moment of the decide or result screen (`resolveLR2DecideTimers`, `resolveLR2ResultTimers`: each running timer with the time it started at), with how much of a result graph shows (`resolveLR2GraphReveal`). The skin family's view asks the state for the ids its skin draws; it keeps only the timer ids and the lane index it stamps.

LR2 answers one set of ids from one state on every screen, so a skin may draw the best record on the play screen or an option's label on the result. The four scene states share those ids (`LR2SongSceneInput`): the chart's, the charts beside it in its folder, the best record's, the rival's, the internet ranking's, the options' and the course's. Each input is optional. Without it, its ids read what LR2 reads without the thing — 0, -1 or an option that is off — and an id LR2 never answers draws nothing.

```mermaid
flowchart LR
  subgraph models["@be-music/player-scene-model"]
    entry["LibraryEntry<br/>PlayOptions"]
    play["PlayState"]
    result["PlayResult"]
    course["CourseView"]
  end
  subgraph state["@be-music/skin-lr2/state"]
    select["resolveLR2SelectState"]
    decide["resolveLR2DecideState"]
    playing["resolveLR2PlayState"]
    results["resolveLR2ResultState"]
    timers["resolveLR2…Timers"]
  end
  ids["LR2SceneState<br/>ops · numbers · texts<br/>sliders"]
  starts["LR2TimerUpdate<br/>timer → start time"]

  entry --> select
  play --> playing
  result --> results
  course --> state
  select --> ids
  decide --> ids
  playing --> ids
  results --> ids
  timers --> starts
```

| Resolver                                                    | Takes                                                                                                                                                   | Gives                                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `resolveLR2SelectState`                                     | The bar under the cursor (`LibraryEntry`), the `PlayOptions`, the record's lamp, the open panels, the skin's custom options and the screen's facts      | Ops, numbers, texts, sliders, button cells                                    |
| `resolveLR2SelectButton`                                    | A `#SRC_BUTTON` type                                                                                                                                    | What it asks for: a panel, a hi-speed step, an option to cycle or set, a play |
| `resolveLR2SelectTimers`                                    | The screen appearing, the cursor moving, a panel opening or closing, making a course starting or ending                                                 | Timers 0, 10-13, 15-18, 21-29 and 31-39                                       |
| `pickLR2BarBody`, `resolveLR2BarLevel`, `resolveLR2BarLamp` | A bar of the list, its chart, its record's lamp                                                                                                         | The bar body, level and lamp it draws                                         |
| `resolveLR2DecideState`                                     | The chart about to be played, the options, the record and the course                                                                                    | Ops, numbers, texts, sliders, bar graphs, button cells                        |
| `resolveLR2PlayState`                                       | The play's setup (`LR2PlaySetup`: chart, lanes, features, options, gauge, course) and a frame (`LR2PlayFrame`: a `PlayState` view, the score, the time) | Ops, numbers, texts, sliders, bar graphs, button cells                        |
| `resolveLR2PlayTimers`, `resolveLR2LaneTimer`               | A moment of the play (scene stages, a judgement, a full combo, the gauge, a lane, a seek), a lane                                                       | Timers 0, 2, 3, 40-49, 142-144 and the lane banks 50-139                      |
| `resolveLR2ResultState`                                     | A `PlayResult`, the record it met, the target, its course, the played skin's `#FLIPRESULT`                                                              | Ops, numbers, texts, sliders, bar graphs, button cells                        |
| `resolveLR2CourseOps`, `resolveLR2CourseText`, …            | A `CourseView`, a course being made                                                                                                                     | The course ops, numbers and texts, the course maker's ops, texts and buttons  |

The resolvers are pure and deterministic: they read no clock, no DOM and no renderer, draw no random number, and import only the scene models, the engine's rules, the chart model, the id tables and the parsed skin's types. Time comes in as an input — the clock numbers through an `LR2Clock`, a play's time through its frame, each timer's start through the moment's `at` — and `pnpm run check` holds `src/state/` to the runtime-neutral and clock-free lint rules. The LR2 family views of the web runtime (`view/lr2/`: the select, decide, play and result screens) call them.

The LR2 play view (`view/lr2/play-view.ts` in `@be-music/player-browser`) reads the play's ops, numbers, texts, sliders and bar graphs off each frame with `resolveLR2PlayState`: the frame's `PlayState`, the score, the time, the score readout, the BPM and the frame rate. It starts and stops the play's timers from each frame's moments with `resolveLR2PlayTimers`. A timer runs on once its animation has played, as in LR2, and the skin's `loop` column says whether the element goes, stays or repeats:

| Moment                         | Timers                                                                   |
| ------------------------------ | ------------------------------------------------------------------------ |
| The scene starts               | 0, and 1 (`#STARTINPUT` later)                                           |
| Loading ends, the chart starts | 40 (READY); 41 and 142                                                   |
| The play ends (end, ESC, F5)   | 2 (`#FADEOUT`)                                                           |
| The play fails (gauge emptied) | 3 (`#CLOSE`), alone                                                      |
| A judgment on a side           | 46 / 47, restarted on each one                                           |
| A full combo                   | 48 and 49; in a two-player BATTLE the player's own                       |
| Every note is judged           | 143 for the 1P player, 144 for the 2P player                             |
| The gauge rises, reaches 100 % | 42 / 43; 44 / 45, until it drops                                         |
| A bomb on a lane               | the lane's bomb timer (50-69), until the playfield retires the bomb      |
| A long note held on a lane     | the lane's hold timer (70-89), faded out over its span after the release |

The full gauge's timers (44 / 45) also run from the start of a play on a HARD, DEATH, P-ATTACK or G-ATTACK gauge, a course stage entered below 100 % included. There they stop at the first judgment. They do not run for the full GROOVE and EASY gauges of a course. An empty POOR breaks no combo, so it keeps no full combo's timer from starting.

The key-on bank (100-119) shows the play session's key beams. The session keeps them by channel, for every family (`keyBeamStartedAt`, `keyBeamFadeStartedAt`), and the LR2 view maps each lit channel onto its key-on timer (`resolveLR2LaneTimer('key-on', …)`). The lane index and the timer ids stay in the LR2 view; the session and the shared playfield go by channel.

The battle options reach the play state through its setup (`options.battleMode`, `lr2ExtraMode`, `gauge2P`, and the lanes' `battleSourceVariant`) and, for a two-player BATTLE, the frame's `secondPlayer` (the 2P player's `PlayState` view and score). The 2P player reads on numbers 120-136 (the 1P player's 100-116 off the 2P score; 108 / 128 are each player's EX score less the other's), ranks 210-217, gauge ranges 250-260 and the 2P groove gauge (index 1, drawn only when there is a 2P player). In a play of one player the target stands in for the 2P player, as in LR2: number 108 and numbers 120-136 read the target at this point of the play. Ops 10-13 follow the key filter and battle mode as LR2 lights them (10 a double-play filter or D-BATTLE / SP TO DP, 11 and 13 BATTLE, 12 either), EXTRA MODE lights 53 instead of 52, and the key-mode ops 160-164 follow the source chart, not the converted lanes: BATTLE on a 7KEY chart lights 7 KEYS, D-BATTLE and SP TO DP on a 5/7KEY chart light 10 / 14 KEYS beside it (`resolveLR2PlayKeyModeOps`). On the select screen, button 56 cycles BATTLE through OFF, BATTLE, D-BATTLE and SP TO DP (`LR2_BATTLE_CYCLE`), and text 69 labels it as LR2's `optionstr.csv` does (COUPLE on a double-play chart, DP TO SP / 9 TO 7 for SP TO DP there, DISABLE where it does not apply). The option panels are drawn whether they are open or not, and only their clicks wait for the panel. A button draws the cell of its option on every screen. Buttons 42 / 43 step the 1P / 2P lane option through LR2's own six values, OFF, MIRROR, RANDOM, S-RANDOM, SCATTER and CONVERGE, by the half clicked (`stepLR2LaneOption`, [ADR 0019](./adr/0019-source-qualified-option-values.md)); another source's RANDOM, S-RANDOM or CONVERGE steps on from the cell of its name, and any other value moves to OFF.

The select screen's sliders can be dragged: the song list (1), hi-speed (0.10 to 9.90), the lane cover and LIFT while they are on, and the volumes (17-19), which the Options dialog shows as Master, Key sound and BGM. A press anywhere on the track takes the slider, puts the middle of its knob under the pointer and holds it, outside the track too, until the release (`resolveLR2SliderGrip`, `resolveLR2SliderChange`). The `disable` column stops a drag, as in LR2.

These buttons act beside the play options, each step going by `plusOnly` or the half clicked:

| Button  | What it does                                                                                                                      |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 13      | Opens the Options dialog on the lanes' keys                                                                                       |
| 14      | Opens the [pane of the skin's options](#a-players-options-files-and-offsets)                                                      |
| 19      | Plays the selected replay slot                                                                                                    |
| 76, 77  | Step the target's rate, and the target through LR2's own                                                                          |
| 83      | Steps the save rule of replay slot 1 through OFF, ALWAYS, HISCORE, CLEAR and FULLCOMBO, as text 81 names it (`stepLR2ReplaySave`) |
| 90      | Marks the chart as a favorite. LR2's third state, "ignore", does not exist                                                        |
| 200-209 | Open the text of a `#HELPFILE` in the README dialog, on timers 15 and 16. A file that is missing opens nothing                    |
| 331     | Switches LIFT on both sides                                                                                                       |

A chart the library took in within the last 24 hours draws its title with `#SRC_BAR_TITLE` index 1. A skin without index 1 draws no title for it, as in LR2. A chart with a rival's score draws both lamps (`#SRC_BAR_MY_LAMP`, `#SRC_BAR_RIVAL_LAMP`) and the mark of who leads (`#SRC_BAR_RIVAL`), by the rival with the best EX score on that chart or the one whose folder is open. LR2 picks one rival for the whole list.

The search box opens on the skin's own editable text (`#SRC_TEXT`, `st` 30), whatever the size of the canvas. A skin that shows none gets the application's field at the foot of the screen.

The best record keeps the judgment counts and the money score of the play with the best EX score, the clear and fail counts and the options the chart was cleared with, for numbers 70 and 77-89, graphs 40-46 and ops 118-145. A record from before Be-Music kept them reads 0 there until a better EX score is set. The player's totals (30-39) start with the first play that counts them. The pacemakers (150-153, graphs 12-15) follow the best play's own course where a replay slot holds that play, and a straight line otherwise, where LR2 without a ghost reads 0.

While the player is signed in to the Scoreboard, its ranking and the rival fill numbers 92-95, 179-182, 200, 218-220, 271-274 and 293, timer 177, ops 50 / 51, 334, 600-608, 610-616, 624 / 625, and text 1. Text 20 carries the Scoreboard's answer to a submission in the player's language. Signed out, the ranking reads as offline.

The automatic judge timing (see [Play options](play-options.md#judge-timing-and-automatic-adjustment)) follows LR2's select panel: button 74 steps the judge timing by 1 ms, up or down by `plusOnly` or the half clicked, stopping at ±99 ms (`stepLR2JudgeTiming`; a timing the adjustment carried past that range only moves back toward it), button 75 cycles it through OFF, ON and SILENT (`LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE`, beatoraja's calibration starting over at OFF), text 80 labels it OFF, ON or SILENT (beatoraja's as OFF), and number 12 shows the judge timing in milliseconds on the select screen and, as the adjustment moves it, during play (the frame's `judgeTimingMs`). Under SILENT the play screen draws no NOWJUDGE / NOWCOMBO, as LR2 does; LR2's GHOST op 34, lit for SILENT too, is always lit since Be-Music has no ghost.

The result screen follows the skin's own timing: `#STARTINPUT` opens the input, the graphs draw over the time the skin's graph rows give (timers 150 and 151), a press skips them, and the next one shows the record update (timer 152) before the fade-out (`#FADEOUT`, timer 2). The gauge and score graphs stamp the skin's own cell along the field, and the gauge graph splits at the clear border into its two pictures. `#FLIPRESULT` in the play skin, unless the result skin says `#DISABLEFLIP`, swaps the two players.

## Parsed directives

Implemented directives include:

- `#INFORMATION`, `#ENDOFHEADER`
- `#INCLUDE`
- `#IMAGE`
- `#LR2FONT`
- `#FONT`
- `#CUSTOMOPTION`
- `#CUSTOMFILE`
- `#SETOPTION`
- `#STRETCH`
- `#SCRATCHSIDE`, `#NOBGA`, `#CUSTOMFOLDER`
- `#STARTINPUT`, `#SCENETIME`
- `#LOADSTART`
- `#PLAYSTART`
- `#CLOSE`
- `#RELOADBANNER`
- `#RESOLUTION`, `#TRANSCOLOR`, `#FADEOUT`, `#SKIP`, `#LOADEND`
- `#HELPFILE`
- `#FLIPSIDE`, `#FLIPRESULT`, `#DISABLEFLIP`
- `#IF`, `#ELSEIF`, `#ELSE`, `#ENDIF`

Implemented element families include:

- Image elements with `#SRC_IMAGE` / `#DST_IMAGE`
- Number, text, slider, bargraph, button, and mouse cursor elements
- Play-scene elements for BGA, groove gauge, judge line, measure line, judge/combo effects, key-on effects, LN hold effects, and bombs
- Play-scene note graphics: `#SRC_NOTE`, `#SRC_LN_START` / `#SRC_LN_BODY` / `#SRC_LN_END`, `#SRC_MINE`, and their `#SRC_AUTO_*` autoplay variants, drawn on a lane an auto scratch plays, 2P's too
- KaleidBeat's note graphics: the CN / HCN / HLN parts, the long-note body images by state, and `#SRC_POTION` / `#DST_POTION` ([KaleidBeat extensions](./research/kaleidbeat-extensions.md#skin-note-images))
- `#SRC_README` / `#DST_README` and `#SRC_ONMOUSE` / `#DST_ONMOUSE` elements
- Select-scene bar body, title, level, lamp, my lamp, rival / rival lamp, rank, flash, cursor, and click-target elements
- Result-scene gauge chart and score chart elements
- beatoraja's additions to the shared elements: `#SRC_GROOVEGAUGE_EX` and `#SRC_NOWJUDGE_3P` / `#SRC_NOWCOMBO_3P`
- beatoraja's graphs over the chart: `#SRC_NOTECHART`, `#SRC_NOTECHART_1P`, `#SRC_BPMCHART`, `#SRC_TIMING_1P` and `#SRC_TIMINGCHART_1P`
- beatoraja's covers, image sets, number ranges, bar labels, trophies and graphs, missed and growing notes, and PMS characters ([Skins written for beatoraja](#skins-written-for-beatoraja))
- LR2 special graphics for `STAGEFILE`, `BACKBMP`, `BANNER`, skin thumbnail, black, and white runtime-bound textures

## Asset resolution

`loadLR2SkinFromSourceFiles()` receives a collection of source files and resolves paths relative to the current skin file.
The resolver normalizes LR2-style path separators and performs case-insensitive lookup because real LR2 themes often mix path casing.

The resolver also supports wildcard asset references used by LR2 themes ([which file a `#CUSTOMFILE` takes](#reading-a-skin)).
When an asset lives inside a DXA archive, the DXA reader exposes the archive entries to the same lookup path. A theme load only lists them: an entry is unpacked when a scene reads it (`readLR2FileBytes`), as a theme can pack several times what a play uses (LITONE4: 380 MB of archives, 1.6 GB unpacked).
TGA images are decoded by `tga.ts` and DDS images by `dds.ts` (the browser player registers it as the `.dds` decoder, since browsers cannot decode DDS), and bitmap fonts are prepared from `#LR2FONT` declarations by `font.ts`.

## Browser player usage

`@be-music/player-browser` consumes the parsed skin model in these family views:

- `view/lr2/select-view.ts` (with `select-bars.ts`)
- `view/lr2/decide-view.ts`
- `view/lr2/play-view.ts` (with `play-setup.ts`, `play-elements.ts`, `play-timers.ts`, `play-turntable.ts` and `play-hud.ts`)
- `view/lr2/result-view.ts`

Shared code in `skin/lr2/` evaluates destination keyframes (`keyframes.ts`) and op-gated visibility (`scene-render.ts`), and draws source cells, numbers, sliders and bargraphs (`render.ts`) and texts (`skin-text.ts`) on an `LR2DrawSlice` (`draw-slice.ts`), which keeps the skin's order and reuses the sprites of the last frame.
The views light ops, start timers and resolve numbers, texts, buttons and sliders through the [scene-state resolvers](#scene-state).
The browser player binds runtime values such as song metadata, current judge, combo, gauge, score, BGA textures, play options, and result history onto the parsed skin elements.

## Compatibility boundary

The parser is intentionally permissive.
Malformed element lines are skipped when they cannot produce a useful object, while the rest of the skin continues to load.
This matches the practical needs of LR2 theme loading, where one broken optional asset should not block the whole browser player.

Only the Lunatic Rave 2 default skin set is treated as verified.
Other LR2 skins may load, but small layout differences, missing animation details, or unimplemented button behaviors can remain.

Where the stock documentation and OpenLR2 disagree or the documentation says nothing, the ids follow OpenLR2. Some of its readings look odd and are kept on purpose:

- Every gauge but GROOVE and EASY counts as a red one (ops 42-45), and op 46 is always lit.
- The gauge number and the parts of the gauge step by 2 %.
- An empty POOR counts among the POORs (numbers 114 and 177, graph 24, op 332).
- A bar graph with nothing to show draws nothing.
- Text 1 is the target's name, or `NO TARGET`.
- A chart without a known difficulty lights op 150.

## Known gaps

- The parser does not implement every LR2 directive or every `button_type`. These buttons do nothing, for want of the setting or the screen: 18 (tag editor), 20-33 (effects, equalizer, pitch and the volume switches), 71 (ghost position), 80-82 (screen mode, colour depth and vsync), 100-157 (key config), 170-191 and 220-229 (skin select) and 210 (ranking page).
- Skins written for beatoraja: an image starts its animation at the time of its first row, as in LR2, where beatoraja does not subtract that time. `#SAMPLEBMS`, the key-config panel and the practice mode's time lines have no counterpart. A `#JUDGETIMER` other than 1 does not take CRAZY DARK2 (no bombs) into account.
- System font rendering is a browser-renderer concern; `@be-music/skin-lr2` only preserves the declared font metadata.
- Renderer-specific behavior such as PixiJS texture upload, video BGA playback, WebAudio system sounds, and DOM text input overlays lives outside this package.
- The sliders of the play screen cannot be dragged, nor those of the ranking (8), the skin select screen (7), the equalizer (10-16) and the effects (20-26).
- The judgment position a player sets in LR2, in pixels on both axes, has no effect. Be-Music's own option moves the judgment of the built-in skins only.
- `#SRC_BAR_RANK`, which LR2 draws only in its ranking list, is parsed and not drawn. `#TEXTMERGIN` has no effect, since the README dialog scrolls by itself.
- Where the scene state still differs from LR2 (OpenLR2), each for want of data or a screen Be-Music does not have yet:
  - The trial level (numbers 40 / 41) reads 0: there are no trials.
  - The Scoreboard's summary does not say how many players cleared a chart with each lamp but FULL COMBO (210-217), how often it was played in all (201), when the ranking was last updated (294), or a rival's money score, combo, BP, play counts, judgment counts and place (270, 275-289 and 292). These read 0.
  - The equalizer, the effects and the pitch do not exist: their sliders, numbers and buttons read as off.
  - Text 29 reads an INSANE chart's play level where LR2 reads the ex level its database keeps.
  - A chart listed from an online catalog may lack its notes or BPM. LR2 has no such charts; the numbers stay undrawn (`isLR2CatalogGap`).
  - On the result screen ops 400-402 follow the chart's key mode, and the other screens light none: there is no key-config screen whose page they could follow.
