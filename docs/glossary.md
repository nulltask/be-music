[Japanese version](./glossary.ja.md)

# Glossary

These are the terms used in the `be-music` specifications and implementation. The definitions follow BMS and bmson conventions where those agree with the repository’s usage.

## Usage Rules

- **chart** is the default word for a playable arrangement of timed objects and resource references. A **chart file** serializes a chart; the arrangement and its file bytes are different identities.
- **track** names the musical work, independently of a playable arrangement. One work can have multiple charts; title and artist are descriptive metadata, not unique identifiers. Do not infer a separate track entity or identity from those fields.
- Use **track** / `Track` / `trackId` for individual musical works. **Music** may describe music in general, but is not the entity name. A track is distinct from an **audio asset** (a file payload) and an **audio track** (a recording or editor timeline lane). Keep screen names such as **Music Select** and external keys such as `preview_music` unchanged.
- **song** is not the default repository term. Use it only when referring to an external specification name or file name such as `song.mid`, `bemuse-song.json`, or `songs[]`.
- **Music Select** is a screen name. The unit selected and restored on that screen is still a chart.
- In the library a select screen browses, a chart is a **library chart** (`LibraryChart`): a chart bar is `{ kind: 'chart', chart }`, a folder lists its `charts` and a course stage names its `chart`. Code names now say chart (`PlayResult.chart`, `BrowserChartCollectionStore`, `BrowserAssetSource`, the skin SDK's `chartBestRecord`, `BeMusicChartBestRecord` and `resolveChartStats`).

## Preferred Spellings

Use these terms in documentation, source comments, and user-facing text. Code identifiers follow [the naming rules](../AGENTS.md); preserve names required by BMS, bmson and external services while aligning project-owned names with this vocabulary.

| Concept                                                                 | English              | Japanese              | Code                                                                |
| ----------------------------------------------------------------------- | -------------------- | --------------------- | ------------------------------------------------------------------- |
| Playable arrangement                                                    | chart                | 譜面                  | `chart`                                                             |
| Musical work shared by charts                                           | track                | 楽曲                  | `track`                                                             |
| JSON-based chart format                                                 | bmson                | bmson                 | `bmson` / `Bmson`; existing `BMSON_*` constants remain unchanged    |
| Judgment result                                                         | judgment             | 判定                  | `judge` in existing APIs                                            |
| Recorded input replay                                                   | replay               | リプレイ              | `replay` / `Replay`                                                 |
| Profile image                                                           | avatar               | アバター              | `avatar`                                                            |
| Unique public user name                                                 | handle               | ユーザー名            | `handle`                                                            |
| Name shown beside an avatar                                             | display name         | 表示名                | `displayName`                                                       |
| Enter or end an authenticated session                                   | sign in / sign out   | ログイン / ログアウト | `signIn` / `signOut`; preserve authentication library contracts     |
| Deployment environments                                                 | production / preview | 本番 / プレビュー     | `production` / `preview`                                            |
| Product name                                                            | Be-Music             | Be-Music              | `be-music` only in identifiers; `BeMusic` / `beMusic` in code names |
| Code-based browser-player skin                                          | Be-Music Skin        | Be-Music Skin         | `BeMusicSkin`; family id `built-in`                                 |
| Opening a release in Be-Music Play to try it, without adding it         | try                  | テストプレイ          | `try` (`tryURL`, `tryInPlay`)                                       |
| Files of one BMS uploaded to the Registry                               | BMS                  | BMS                   | `distribution` (`distributionPathOf`)                               |
| One published, immutable version of a BMS in the Registry               | release              | リリース              | `release` (`releaseId`)                                             |
| Personal publishing name of one account in the Registry                 | Artist               | アーティスト          | `artist` (`artistId`)                                               |
| Group of accounts that manage and publish work together in the Registry | Team                 | チーム                | `team` (`teamId`)                                                   |
| Artist or Team, as one who publishes in the Registry                    | Creator              | クリエイター          | `publisher` (`publisherId`)                                         |
| Curated collection of Registry releases                                 | Package              | パッケージ            | `package` (`packageId`); `pkg` for a variable                       |
| Handing a track or a Package over to another Creator                    | transfer             | 転送                  | `transfer` (`transferId`)                                           |

Use **play history** for a collection or list of plays, and **replay** for one recorded replay; these are different concepts. Use **sign-in** and **sign-out** as modifiers or nouns, and **sign in** and **sign out** as verbs. A UI **icon** is a symbol for an action or entity; a user's profile image is an **avatar**.

Use **replay** for recorded playback data: `BeMusicReplay` for its type, `replay` for data, and verbs such as `parseReplay`, `serializeReplay` and `simulateReplay` for operations. Reserve **log** for diagnostic or execution logs.

In the Be-Music Registry, a **Package** is a collection of releases that an Artist or a Team curates and publishes in Editions; it was called a Compilation before. The files uploaded for one work are a **BMS**, and a Distribution in code and the data model. Qualify other packages: an npm package, a Bemuse asset package. The manifest of one release is the **BMS Release Manifest**.

Call an Artist or a Team a **Creator** in prose and UI text, and keep `publisher` for the code, the API and the data model. A Team's members manage its tracks, Packages, Courses and difficulty tables together, each with their own role. In Japanese prose and UI text, write the Registry's Artist, Team, Creator and release as **アーティスト**, **チーム**, **クリエイター** and **リリース**. Keep the English names only in code, API paths and data model names. Call the release of a held key 解放 in Japanese, so it does not read as a Registry release.

Use **chart** in code names for playable arrangements and **track** for musical works. Keep external names such as beatoraja’s `song` table and `BMSONDecoder` unchanged.

Call the judge ruleset that follows That-Which-Must-Not-Be-Named **DX Mode**: `DX Mode` in prose and on screen, `dx` in serialized values (`dx`, `dx/0`, `dx:BATTLE`) and `DX` in code names. Write **That-Which-Must-Not-Be-Named** in English or **名前を言ってはいけないあのゲーム** in Japanese for the game itself. Code names of the game's own things that no ruleset owns, such as its lane layouts and DJ LEVEL ninths, use `DX` too. Do not write the ruleset's earlier id or label; nothing reads the earlier id any more ([ADR 0067](./adr/0067-dx-mode-ruleset.md)).

Write the product name **Be-Music** in all prose and user-facing text: documentation, READMEs, source comments, UI copy, page metadata and package descriptions. Service names follow it (**Be-Music Play**, **Be-Music Scoreboard**, **Be-Music Accounts**, **Be-Music Dashboard**), and so do glossary terms built on it: a code-based skin is a **Be-Music Skin** (plural **Be-Music Skins**), capital S, in English and Japanese alike. Keep lowercase `be-music` only where it is an identifier or machine-read: package names (`@be-music/*`), the repository name in code formatting, domains and URLs (`be-music.app`), file, format and MIME names (`be-music-replay`, `.bmplay`), custom element and CSS names (`be-music-*`), OAuth scopes and client ids (`be-music:api`), the passkey `rpID`, storage keys, database values, log paths (`~/.be-music/...`) and anything else persisted or compared by code. Existing CHANGELOG entries stay as written.

## Score And Resources

- **BMS**: Be-Music Source text score format. It consists of header and object lines such as `#TITLE`, `#WAVxx`, and `#mmmcc:...`.
- **bmson**: JSON-based score format with structures such as `info`, `sound_channels`, `bga`, and `lines`.
- **chart**: A playable arrangement of timed objects and resource references. A chart file is its representation in BMS, bmson, or the internal JSON format; Music Select selects a library chart, not an abstract musical work.
- **metadata**: Descriptive data outside the note body, such as title, artist, genre, comments, `#STAGEFILE`, `#BACKBMP`, and `#BANNER`.
- **resource**: External audio, image, video, or text file referenced by a chart or skin.
- **keysound**: Audio resource used for notes and BGM. BMS usually uses `#WAVxx`; bmson uses `sound_channels`.
- **intrinsic sample gain**: A linear gain attached to a keysound slot, independent of the playback bus and user volume. Composition uses it to preserve a source stage's level.
- **audio preview**: Short audio played on Music Select. Qualify this as audio preview when deployment environments are also discussed. The runtime prefers `#PREVIEW` or bmson `info.preview_music`.
- **BGA**: Background image or video displayed during gameplay. BGA timelines can have base, layer, layer2, and POOR cues.
- **POOR BGA** (POOR image): Dedicated visual shown for half a second after a `BAD`, a `POOR` or an empty POOR when the chart defines one.
- **STAGEFILE**: Loading-screen image shown after chart selection. It is separate from gameplay BGA.
- **BACKBMP**: Skin special graphic slot backed by BMS `#BACKBMP` or bmson back-image metadata. Browser LR2 and beatoraja scenes can resolve it as chart imagery.
- **BANNER**: Horizontal image shown in Music Select. BMS uses `#BANNER`; bmson uses `info.banner_image`.

## Playback And Judgment

- **channel**: Source-level score lane or event identifier. BMS uses values such as `11`, `16`, and `54`; bmson derives channel identity from fields such as `notes.x`.
- **lane**: Runtime input, drawing, and judgment unit. The player maps source channels to lanes according to the chart mode.
- **scratch**: Scratch lane. SP uses `16`; DP uses `16` and `26`.
- **FREE ZONE**: Special `17` / `27` note. Outside 9KEY it is drawn over the scratch lane and excluded from normal score and gauge targets. A **judged zone** is a FREE ZONE placed by KaleidBeat's `SF`–`SI` objects: one judged note, whose **inner notes** (the scratch taps inside it) are not counted.
- **measure**: Score division. BMS uses the `mmm` part of `#mmmcc`; IR uses `measure`.
- **beat**: Musical position measured in quarter-note units; an ordinary 4/4 measure spans four beats, while a measure-length multiplier changes its span. Beats are distinct from seconds and from the fractional `position` inside a measure.
- **BPM**: Beats per minute. It controls score-time progression.
- **STOP**: Event that stops score time for a duration. It affects visual position and judgment time.
- **SCROLL**: Visual scroll coefficient. It changes note distance, not judgment time.
- **SPEED**: Interpolated visual spacing factor used with `SCROLL`.
- **long note (LN)**: Note with a start and end point. Hold, release, and end judgment depend on `LNMODE`.
- **LNOBJ**: BMS long-note terminator object declared by `#LNOBJ`.
- **LNMODE**: BMS header for the kind of a chart's long notes: `1` LN, `2` CN, `3` HCN, `4` HLN. Every ruleset plays the kind the chart names.
- **judgment unit**: One judgment a chart owes. A tap, an LN and an HLN are one unit; a CN and an HCN are two. `noteCount` of a ruleset or a result counts units, while `countReplayNotes` counts the note objects of a replay's chart. Code: `longNoteJudgmentUnits`, `countJudgmentUnits`.
- **Long Note Override**: Play option that plays every judged long note as one kind (FORCE LN / CN / HCN), or keeps the chart's (AUTO). Code: `LongNoteOverride`.
- **canonical chart / effective chart**: The chart as its source defines it, and the one a play uses after its play options. Rulesets judge the effective chart and change neither.
- **charge note (CN) / hell charge note (HCN)**: Long notes whose tail is judged too (`#LNMODE 2` / `3`). An HCN also drains the gauge while it is not held: while it passes the judgement line it is **gaining** (a key on its lane is down, or its tail was released at GOOD or better) or **draining** (the lane is up; pressing it gains again). Code: the `hell-charge` UI command, the `'draining'` long-note state. An **LN** in the narrow sense (`#LNMODE 1`) gives one judgment: its head's, made worse when it is let go too early.
- **back-spin scratch (BSS)**: A charge note (CN / HCN) on a scratch lane. Its tail is judged on a press from another **input source** than the press that hit its head, not on the release. LR2 has no charge notes of its own and takes beatoraja's rule; plugout ends a scratch charge note on its release. Code: `isBackSpinScratch`, `backSpinScratch`.
- **scratch spin**: The way a scratch press turned the turntable, `'cw'` or `'ccw'` (`ScratchSpin`, the replay's `spin`), for display only. A controller that reports rotation sends the direction it turned; a keyboard uses **odd-even**: a scratch lane's keys alternate as the two directions.
- **input source**: The physical input a lane press or release came from: one keyboard key, one controller button, a touch zone, or one rotation direction of a turntable. A replay lists them in `play.inputSources` and every input names one by `source`; a source has a coarse `device` class and a normalised `label`, and a controller's own name (`deviceName`) only when the player opts in to recording it. Code: `InputSource`, `inputSourceKey`.
- **mine**: Damage note. Following LR2, a mine explodes when its lane is held as it crosses the judge line or pressed ahead of the line inside the early `GREAT` window (beatoraja: only held). The explosion drains the gauge by the chart-defined damage. It is not a judgment, but every ruleset except beatoraja counts one `POOR` for it.
- **potion note**: KaleidBeat's recovery note (`Fx` / `Gx`), the opposite of a mine: held through, it restores the gauge by the chart-defined value and is not a judgment.
- **dummy note**: A KaleidBeat object (`Hx`–`Ox`) that is drawn and never judged; there are dummy notes, long notes, mines and potions.
- **HLN**: KaleidBeat's long-note mode 4 (`#LNMODE 4`, `#HLNOBJ`): one judgment and no tail, so an early release costs nothing, with an HCN's gauge ticks while it passes.
- **judgment**: A note evaluation such as `PERFECT`, `GREAT`, `GOOD`, `BAD`, or `POOR`. Use judgment for the result and judge for the verb; use `JudgmentKind` for a kind and `JudgmentTiming` for a timed result. Verb-led engine names and format fields such as `judge` and `judgeRuleset` retain their roles.
- **FAST/SLOW**: Timing-direction display for early or late hits. The current implementation aggregates only `GREAT` and `GOOD`.
- **EX-SCORE**: That-Which-Must-Not-Be-Named-compatible score where `PERFECT=2`, `GREAT=1`, and other judgments add `0`.
- **SCORE**: The displayed score: LR2 uses its normalized 200,000-point money score and plugout its own 100,000-point score; beatoraja and DX Mode display EX-SCORE.
- **groove gauge**: Clear gauge. The default pick is `GROOVE` (LR2's `NORMAL`); the other picks are its gauge types, and the judge ruleset owns each gauge's rules.
- **hi-speed**: The visual note-scroll setting; it changes the presentation and visible interval without changing note timing or playback tempo. External skin labels such as `HI-SPEED` and `HIGH-SPEED`, and existing `hiSpeed` names, keep their spellings.
- **MANUAL / AUTO SCRATCH / AUTO**: Playback modes. `MANUAL` uses player input, `AUTO SCRATCH` automates scratch lanes only, and `AUTO` automates all playable notes.
- **control flow**: BMS branch directives such as `#RANDOM`, `#IF`, and `#SWITCH`. The parser retains them; hosts resolve them once per play, before playback or rendering, with explicit `RandomDraws`.
- **RandomDraws**: The outcome of a chart's control flow for one play: one entry (command, range, value) per `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` line in file order. Drawn once with `drawRandomOutcomes` and shared by the resolver, the engine and the replay.
- **Source layer / Resolved layer**: The two layers a chart is read in. The Source layer (`BeMusicJSON`) is what the file says; the Resolved layer (`ResolvedChart`, built by `resolveChart` in `@be-music/chart-model`) is what the player plays, with every format default and de facto rule applied. See [Architecture](./architecture.md).

## Runtime Packages

- **player core**: The shared `@be-music/player-engine` rules and engine. The package root is the engine (`manualPlay`, `autoPlay`): it prepares a play from the resolved chart, judges it and owns the UI / audio / input runtime contracts. The other entries hold the rules (`./ruleset`, `./course`, `./records`, `./replay`) and what a host shares with a play (`./signals`, `./lanes`, `./display`). Timing, note resolution and timelines live in `@be-music/chart-model`.
- **Node audio adapter**: The Node audio implementation in `@be-music/player-node-audio`. Hosts pass `createAudioSession: createNodeAudioSession` to the engine. The engine owns the audio contract; the adapter owns decoding and output.
- **terminal player**: The `@be-music/player-terminal` CLI and TUI frontend. It provides Music Select, terminal gameplay, terminal BGA, loading screens, and SEA builds on top of the core engine.
- **browser player**: The `@be-music/player-browser` PixiJS/WebAudio runtime and the `@be-music/app-play` Vite host. The runtime makes every screen as a scene session drawn by a family view, behind its host API, and loads the library and the skins and records plays; the player handles browser drops, themes, the Options dialog and the scene router.
- **skin family**: The kind of skin that draws a browser-player scene: `built-in` (Be-Music Skins), `lr2` or `beatoraja` (`SceneFamily`). The host picks it from the loaded themes and the player's choice.
- **built-in family (default skin family)**: The skin family used when no external theme is active or when the host explicitly selects it. It draws select, play and result (and decide, when the skin declares one) through a Be-Music Skin; its play view draws the shared playfield, as the LR2 one does, and the skin draws the chrome around it.
- **Be-Music Skin**: Code-based skin written against `@be-music/player-skin-sdk`. It receives presentation frames and combines Canvas drawing with optional DOM screens. DOM replaces select, decide and result drawing, and adds a HUD beside the Canvas playfield during gameplay; a skin that sets `gameplay.drawsOnDOM` draws the playfield on DOM too.
- **built-in skins**: The Be-Music Skins bundled with the browser player: Synesthesia (the default), Plain, and Native (DOM + Canvas). Native uses reusable components from `@be-music/player-ui`.
- **touch layout / portrait stage**: Gameplay layouts for touch-first devices. The touch layout spreads equal-width lanes across the stage; a skin with a `portraitStage` can also be shown on a portrait (9:16) stage, and one with a `narrowStage` plays on a narrower landscape stage on a tablet's nearly 4:3 screen.
- **LR2 skin**: Lunatic Rave 2 CSV skin format handled by `@be-music/skin-lr2`. The package parses skin files and resolves theme assets independently from PixiJS.
- **beatoraja skin**: beatoraja JSON or Lua skin format handled by `@be-music/skin-beatoraja`. The package parses headers and full skins, resolves options and assets, and normalizes elements independently from PixiJS.

## Internal Model

- **IR (`@be-music/chart-source`)**: Internal intermediate representation for BMS/bmson/JSON charts. It is not an external exchange format.
- **pure IR**: Design policy that `@be-music/chart-source` stores normalized structure and preservation data without owning score semantics.
- **sourceFormat**: IR attribute that names the format whose rules the chart plays by: `bms`, `bmson` or `lrx`. It is the format of the file the chart was read from; a chart written as Be-Music JSON is `bms`.
- **round-trip**: Recreate source structure as much as possible through `parse -> IR -> stringify`.
- **preservation**: The text-level data of the source, kept only for writing a chart back to its format. Play, judgment and fingerprints never read it.
- **editor section**: What editing tools keep with a chart in Be-Music JSON (`editor`), by the name of the tool. It says nothing of the chart, and no other format has it.
- **sourceLines**: BMS preservation data that keeps header, object, and control-flow lines in declaration order.
- **event**: Normalized score event with `measure`, `channel`, `position`, and `value`.
- **position**: IR event position. `[numerator, denominator]` represents a relative position inside the measure.
- **chart semantics (`@be-music/chart-model`)**: Score semantics above IR, including beat resolution, event order, long-note resolution, sample triggers, BGA timelines, and reference BPM.
- **bms.controlFlow**: BMS control-flow array retained by the parser. Branches are not finalized during parsing; a resolved chart has an empty array.

## Identity And Profiles

- **user**: The identity that owns plays and data across services. Use its stable user ID to establish ownership (and the issuer with the subject at OIDC boundaries); a handle, display name, or avatar is not that identity.
- **account**: The user-facing means of accessing a user identity through authentication. Qualify **linked login account** for an external provider association: Better Auth's `account` table stores those associations, not separate Be-Music users.
- **guest**: An account with no way back in yet: no passkey, Google or Discord. It still has a user ID and a handle, can submit and own plays, and can be merged into another account. Rankings and Latest leave guests out unless the viewer turns them on, and guests do not count towards listing a chart. Write "guest" in prose and user-facing text; `anonymous` (`isAnonymous`, the `is_anonymous` column, the `https://be-music.app/anonymous` claim, the `?anonymous=1` query) is only the stored name of this state and appears only in code and external keys.
- **sign up**: Make a new account: start a guest account, start with a passkey, or sign in with Google or Discord for the first time. A new account is welcomed once afterwards (**welcome**, `/welcome`). Write "sign up" as a verb and "sign-up" as a noun or modifier.
- **welcome**: The steps a new account goes through once after it signs up, and again when a guest keeps the account: naming the account, keeping it (guests only), and going on. Recorded as `onboarded_at` on the profile; `onboarding` is the code name.
- **keep (an account)**: Turn a guest into a regular account by registering a passkey or signing in with or linking Google or Discord. Each of these ends the guest state; a passkey is not required.
- **profile**: A user's public presentation: handle, display name, and avatar. Editing it does not create a new user identity.
- **session**: Authentication state with a lifetime. An Accounts session and each app's local session are distinct even when they identify the same user; an engine play session or scene session is not an authentication session.
- **preview environment**: A deployment used to verify changes before production. It is unrelated to an audio preview.

## Chart Identity

- **chart file hash**: A digest of the file's raw bytes, such as SHA-256 or MD5. Reformatting or converting a file can change it without changing what is played. The terminal selection cache's `contentHash` is a chart file hash; its `cacheHash` instead checks the cached summary.
- **chart fingerprint**: The content-based identity used to group plays of a chart, including all its control-flow branches. It is distinct from the chart file hash and from any one branch selected for a play.
- **play fingerprint**: The content-based identity of the chart branch selected for a play. It does not identify a particular player's performance, and lane options such as RANDOM or MIRROR do not make it a play-result ID. See [Fingerprints](./fingerprint-spec.md).

## Runtime And Display

- **candidate note**: Unjudged note searched as the judgment target when an input event arrives for a lane set.
- **keysound fallback**: The sound of a press that judges no note, as LR2 and beatoraja play it. An empty POOR plays the note it is about. Any other press plays the lane's own keysound: the last visible or invisible note the lane has got to, or its first visible note before that.
- **empty POOR**: LR2-compatible blank-keystroke side effect. It flashes `POOR`, triggers POOR BGA, and applies the `EMPTY_POOR` gauge delta without changing judgment counters, combo, EX-SCORE, or score. It is counted apart (`emptyPoor`), and beatoraja's five-key and PMS rules also break the combo on it.
- **stateSignals / uiSignals**: Signal groups that send engine state to UI adapters, including judge, combo, frame, lane flash, and hold state (`createPlayerStateSignals`, `createPlayerUISignalBus` on `@be-music/player-engine/signals`).
- **UI runtime**: Runtime display adapter between the player core and a concrete frontend such as TUI or PixiJS.
- **gameplay worker / UI worker**: Node worker split used by the terminal frontend for heavier gameplay, rendering, and video BGA work.
- **ANSI rendering**: Terminal image/BGA rendering through character cells and colored strings.
- **Kitty graphics protocol**: Terminal image overlay protocol. The terminal player enables it by default and can disable it with `--no-kitty-graphics`.
- **render throttle**: TUI frame-rate limiter.
- **settle delay**: Short delay before Music Select preview playback starts after focus movement.
- **focus key**: Identifier used to restore the selected Music Select entry per directory. It can refer to a chart or to the `random` entry.
- **content hash**: Hash used to detect whether a cached chart body is unchanged. The current implementation uses SHA-256 over raw bytes.
- **cache hash**: Hash used to detect corruption of a persisted cache entry.
- **Sound / Visual status**: Separate loading-screen progress states for audio and visual resources.
- **structured log**: NDJSON execution log written separately from TUI output, usually under `~/.be-music/logs/player.ndjson`.
- **video BGA streaming**: Policy that prepares only the first video frame before gameplay starts, then decodes remaining frames progressively.
- **replay**: A recording for deterministic replay of one play (`*.bmplay.json`), including the resolved chart, input events, and play settings. It is distinct from the summary of the play and from the collection called play history. `bms-replay` re-simulates it under the LR2, beatoraja, DX Mode and plugout rulesets.
- **ghost**: A recorded play shown beside the live one, re-derived from its replay; it only draws, and the live play's judging, records and replay never see it. A ghost's **source** says which replay it plays (the player's own best, a replay slot, a Scoreboard run or a replay file), its **presentation** how it shows (a second playfield, a pacemaker, or a pacemaker with the recorded inputs over the player's own lanes). See [replay.md](./replay-browser.md#ghost).
- **PlayerSummary**: Final playback summary containing judgment counts, FAST/SLOW, EX-SCORE, SCORE, gauge, and clear state.

## Courses, Records And View

- **course run**: One play of a course: its stages in order, or, for NONSTOP, one stitched play. It is ranked and recorded as one run. _Avoid_: course session, course play.
- **stage**: One chart of a course run.
- **carry-in**: The gauge value, course combo and course max combo a stage starts from, left by the stage before it.
- **give up**: Leaving a course run with ESC. A run given up is a failed run.
- **stitched play**: The single chart a NONSTOP course is played as, built by stitching its stages with their connections and placement.
- **IR flag**: Whether a course's runs are ranked, LR2's `ir` column (IR: LR2's internet ranking, not the chart IR above) and beatoraja's `release`; code names it `release`. A course the player made starts unflagged; flagging it is one-way and makes the course read-only.
- **judge ruleset**: The game whose judge windows, gauges and lamps a play is judged and ranked by: `lr2`, `beatoraja`, `dx` (DX Mode) or `plugout`.
- **gauge type**: The gauge the player picks (`GaugeType`), such as `GROOVE`, `HARD`, `DEATH`, `EASY` or `EX-HARD`; each judge ruleset offers its own menu (`resolveGaugeTypes`) and plays the pick on a gauge of its own line-up, named by its gauge id (`NORMAL`, `HAZARD`, `CLASS`, ...). `describeGauge` tells what kind of gauge an id or a pick is, and the gauge of LR2 and of beatoraja it is nearest to.
- **clear lamp**: The class of clear a play earned (FAILED to MAX, `ClearLamp`), stored by an append-only rank that is not its order (LIGHT ASSIST EASY, between ASSIST EASY and EASY, is rank 10). Each judge ruleset awards its own subset; one rule lamps every play (`resolveClearLamp`, `resolveCourseClearLamp` in `@be-music/player-engine/ruleset`).
- **assist class**: How assisted a play is, by the rules of each option's source: `none`, `light`, `assist` or `no-save` (`AssistClass`, `classifyReplayAssists` in `@be-music/player-engine/records`). The judge ruleset decides what follows from it (`resolveRecordPolicy`).
- **BP**: The miss count: BADs, POORs and empty POORs, plus the notes the play never judged because it failed or was given up mid-way (for a course, the notes the run never reached too) (`resolveMissCount`).
- **best record**: The independently retained best clear lamp, highest EX-SCORE, highest max combo, and lowest BP across a player’s plays of a chart or course under one judge ruleset (`BestRecord`). These values can come from different plays; a best record is not a single play result.
- **dan rank**: The highest dan a player has cleared a GRADE course of, kept per judge ruleset and key mode (`DanRank`, `resolveCourseDanRank` in `@be-music/player-engine/records`). The dan a course certifies is read from its name. _Avoid_: grade (the course kind), class.
- **view settings**: What the player saw, apart from what was judged: hi-speed, hi-speed fix, visible time and each side's SUDDEN+, HIDDEN+ and LIFT. _Avoid_: display options.
- **play tempo**: How fast a play runs relative to the chart (`speed`). A play at another tempo is practice.

## Architecture

- **scene model**: The state and rules of one screen, independent of the skin family: what it shows and how it responds. See [ADR 0002](./adr/0002-scene-model-package.md) and [Scene models](./scene-model.md).
- **designed entry point**: A package subpath made for its consumers rather than a file of its layout. `@be-music/player-engine` exports `.` (the engine), `./signals`, `./lanes`, `./display`, `./ruleset`, `./replay`, `./records`, `./course`; `@be-music/player-browser` exports `.`, `./host`, `./skin`, `./collection`, `./audio`, `./recording`, `./compute` and `./controller`. Everything else is internal. See [ADR 0005](./adr/0005-public-entry-points.md).
- **library / library chart / library entry**: What a select screen browses: the charts, grouped into folders at the root, and the course folders (`Library`); one chart in it is a library chart (`LibraryChart`), and one bar of its list is a chart, a folder or a course (`LibraryEntry`, `kind: 'chart' | 'folder' | 'course'`).
- **browse state**: Where the player is in the library and how the list is shaped: the open folders, the cursor at each depth, the search, the sort and filters (the list options) and the favourites (`BrowseState`). Its snapshot (`BrowseSnapshot`, taken with `captureBrowse` and restored with `restoreBrowse`) keeps it across the scenes a play goes through.
- **chart filter expression**: A search that starts with `?`: the SQL `WHERE` clause beatoraja random courses use, with an optional `ORDER BY` / `LIMIT`, run against each chart's song columns, best record (`score.*`) and song information (`information.*`) (`parseBrowseSearch`, `parseCourseChartFilter`).
- **play state**: What every play screen reads of a play, fed by the engine's frames and judgments: the running gauge and EX-SCORE with their graphs, the combo, the timed judgments, and the view settings (`PlayState`, changed only through `reducePlayState`).
- **play result**: The one result payload of a single play, a course stage, a course run or a NONSTOP run (`PlayResult`); its run kind (`single`, `stage`, `course`, `nonstop`) says which. Every result screen reads it.
- **system sound set**: A theme's cues and jingles by slot (cursor, decide, folders, option panels, select BGM, clear / fail jingles, …), each resolved to bytes or to a path in the theme (`SystemSoundSet`).
- **scene session**: The one implementation of a screen's behaviour, shared by every skin family (`session/` in `@be-music/player-browser`): browsing, chart preparation, the engine, input, sound and endings. Each tick it hands its family view a frame built over the scene models and takes back intents. See [ADR 0001](./adr/0001-skin-families-only-draw.md).
- **family view**: How one skin family draws a scene model (`view/built-in/`, `view/lr2/`, `view/beatoraja/`); it draws the session's frames, returns the player's actions as intents and never runs the engine.
- **family kit**: What a host hands a scene to draw it with, per skin family: a Be-Music Skin with the player's settings for it (`built-in`), an LR2 skin (`lr2`) or a loaded beatoraja theme entry (`beatoraja`) (`SelectKit`, `DecideKit`, `PlayKit`, `ResultKit`).
- **host API**: `@be-music/player-browser/host`: `PixiSceneHost`, which shows one scene at a time, and `createSelectScene`, `createDecideScene`, `createPlayScene` and `createResultScene`, which make each screen from a family kit as a `SessionScene`.
- **scene lifecycle**: The one contract every scene implements (`PixiScene`): `root`, `identity` (`{ kind, family }`), `enter`, `exit` and `dispose`. A host changes scenes only with `setScene`.
- **intent**: What a player's action on a view means for the scene: open a folder, start a course, cycle the gauge.
- **play loop / judge strategy**: The one engine loop every play runs through, and the manual, auto or replay judging plugged into it. See [ADR 0003](./adr/0003-one-play-loop.md).
- **seek**: Moving a running play to another chart second: a command to the play loop (`{ kind: 'seek' }`), never a new run. The judge state there is the one a play from the start reaches, and every seek starts a new frame generation. A play that seeks is practice and records no replay. See [ADR 0016](./adr/0016-seek-play-loop-command.md).
- **AUTO takeover**: AUTO taking the lanes of a running manual play, and handing them back: a command to the play loop (`{ kind: 'auto-play' }`), never a new run and not a seek. The audio, the position, the score, the gauge and the combo go on. A play whose lanes changed hands records no replay. See [ADR 0049](./adr/0049-auto-takeover-of-a-manual-play.md).
- **scene router**: The host's single owner of the current scene and every transition (`app/scene-router.ts` in the web player). See [ADR 0006](./adr/0006-scene-router.md).
- **audio service**: The one way the web player plays sounds outside a play's chart (`createAudioService` on `@be-music/player-browser/audio`): the select BGM, cues, jingles, chart preview and skin sounds, on one system `AudioContext`. Each play opens its own context through it (`openPlayGraph`). A scene passes itself as the owner of what it starts and stops it with `stopOwned`. See [ADR 0007](./adr/0007-one-system-audio-context.md).

## Related Documents

- [Code domain vocabulary review](./code-vocabulary.md)

- [Specification top](./README.md)
- [BMS implementation specification](./bms-spec.md)
- [bmson implementation specification](./bmson-spec.md)
- [Bemuse implementation specification](./bemuse-spec.md)
- [Player implementation specification](./player-spec.md)
- [Terminal player implementation notes](./player-tui.md)
- [Browser player implementation notes](./player-browser.md)
- [Scene models](./scene-model.md)
- [Architecture](./architecture.md)
- [Replay (play history) specification](./replay.md)
- [Writing a Be-Music Skin](./be-music-skin.md)
- [LR2 skin implementation notes](./lr2-skin.md)
- [beatoraja skin implementation notes](./beatoraja-skin.md)
- [BMS/bmson intermediate representation (`@be-music/chart-source`) implementation specification](./json-spec.md)
