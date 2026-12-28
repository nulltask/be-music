# @be-music/player-ui

## 0.11.0

### Minor Changes

- e96e779: `be-music-chart-list` shows a folder's icon in place of the `DIR` badge, named for screen readers by what the folder lists: a folder, a Bemuse server, a difficulty table, a Registry Artist, Team or Package, or a category of the built-in select screen (Library, Favorites, Recent, Challenges, Rivals, Level, Courses, Records, Added from, Creators, Folders and servers and Discover the Registry). The heading bars of the search results get a rule, and the bar listed while more of a folder is read a turning loader.
  
  A chart's row shows what its folder says of it (an entry's `note`) before the artist.
  
  Render only the visible rows, nearby entries and the selected row in large chart lists to keep scrolling responsive.
- 45e0404: `be-music-chart-score` colours a 9 KEY chart lane by lane: the notes, long notes and lanes take the colours of the nine buttons, as in the playfield, instead of the white and blue of the keys-and-scratch modes. `ChartScoreLane` carries the lane's `button`, and the `--be-music-chart-score-button-*` custom properties (`white`, `yellow`, `green`, `blue`, `red`) set the colours.
- 4addf35: `be-music-chart-list` lights the player's and an opponent's clear lamps on a chart's row, and `be-music-chart-details` shows the player's place, the clear rate and the opponent's score, through their new `bestRecord` and `scoreboard` properties. `be-music-select-screen` hands both on from its frame.
- c98b937: The select screen has controls that filter the open folder: by text, by source or folder name, by the limits of the initial BPM, the note count and the chart level, by clear lamp and DJ level, and Playable only. It emits `folder-filter-change` when users edit or clear them.
  
  When Playable only hides matching charts that need a connection, the screen shows how many, and players can show unplayable charts again without losing the other filters. It also shows the controller menu.
- b96e9c8: `be-music-notes` and `be-music-playfield` draw `frame.invisibleNotes`, the notes that only sound, as green bars under the notes to hit.
- fc473cc: Count an empty POOR once. Under LR2 the BP counted each twice, and the notes judged, the pacemaker and the combo breaks counted them as notes. The panels of both players now read the counts the runtime gives, and `resolveGameplayPanels` returns the combo breaks as `comboBreaks`.
- 405dcd8: Show the Long Note Override in the play settings panel.
- 89cebc8: `be-music-playback-controls` and `be-music-preview-hud` have a gear left of the full-screen button that opens an options menu. Set `autoPlay` for an AUTO checkbox (`auto-play-change`), and `options` in the controls' `data`, or `playbackOptions` on the HUD, for the key sounds, the BGM, the invisible notes and a hi-speed slider from 1x to 10x (`playback-option-change`). Without either there is no gear.
- b96e9c8: `be-music-preview-hud` shows a centred spinner with the loaded share while the play loads its samples and BGA (`stage: 'loading'`). Style or hide it through the `buffering` part.
- cb8f3af: The gameplay HUD names the 2P player (`BeMusicSecondPlayerRuntime.name`, such as a rival ghost's): the cabinet's 2P plate shows it in place of Player 2P, held to the 1P plate's width, and the compact HUD's 2P block in place of 2P.

### Patch Changes

- adcec48: Use Basecoat's components in the DOM player screens: the decide screen's loading bar is Basecoat's progress bar instead of a native `<progress>`, the seek and volume sliders take Basecoat's range style (thumb ring and disabled look), and the judgment table is a Basecoat `.table` that keeps its compact rows.
- 3c96bf7: `basecoatTheme` carries only the Basecoat components the elements use instead of all of Basecoat: its stylesheet, which ships inside the JavaScript, shrinks from about 222 KB to 92 KB (22 KB to 10 KB gzipped). The elements look the same.
- 11515a7: A BGA video drawn by a DOM playfield, such as the embed preview, is no longer squeezed into the square BGA frame: it keeps its aspect, centered over black, as the built-in view draws it.
- 77cecbb: The playfield draws 9 KEY notes as round, glossy bars in the colours of the nine buttons, instead of the flat white and blue bars of the keys-and-scratch modes. The lanes, their key beams and their hold marks take the same colours, and the keys under the judgement line are round instead of square. A line across a note's middle marks its judgement position, which the note is centred on; mines, potions and invisible notes are centred too.
- 11efbaa: Show the ruleset `dx` as DX Mode in the play settings.
- 3eb47b5: Draw the foot pedal's lane in lime, with a flat plate under it instead of a key.
- 548af56: Count only the notes the player scores in the chart score's note counts: a FREE ZONE of `17` / `27` is drawn but not counted, and a KaleidBeat `SF`–`SI` zone counts once without the scratch notes inside it. `be-music-notes` and `be-music-playfield` draw `frame.freeZones` as a band under the notes.
- beed5b3: The icon-only buttons of `be-music-playback-controls` (play / pause, mute, options, full screen) and the paused preview's play button name themselves in a tooltip on hover, as their `aria-label` does for screen readers. The Basecoat theme now includes Basecoat's tooltip, with a point toward its button as in the services' tooltips.
- 445ec79: The DOM playfield dropped frames on dense charts because every part canvas cleared and repainted each frame. A part now repaints only when its data changed (a still BGA image counts as unchanged; a video or keyed layer still repaints), hides its canvas while it has nothing to draw so the browser does not composite an empty layer, and the judgment display sets the canvas font only when it changes.
- 79c3ef1: The playfield paints a KaleidBeat potion in the mine's colours inverted, a teal edge with a light core.
- d55ecd4: The playfield marks a charge note to let go of at its end with a solid triangle on its tail, so it does not look like a note to hit, and draws an HLN's tail as faint as an LN's, since nothing is judged there. The triangle and the back-spin chevron are lime inside a dark rim and point down at the tail: the white chevron pointing up blended into the white notes beside it and was hard to see on a lit key beam.
- dce645e: Show chart modes, difficulty, clear lamps and playability in selection details and expose them to assistive technology, with a note when a chart requires a connection or its release is unavailable. Offer details for unresolved charts and missing course stages while keeping retries available.
- Updated dependencies: `@be-music/player-skin-sdk@0.17.0`, `@be-music/chart-model@0.14.0`

## 0.10.3

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.16.0`

## 0.10.2

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.15.0`

## 0.10.1

### Patch Changes

- e79522c: Dim unavailable Bemuse server rows in the Native skin and announce their disabled state while keeping them in the keyboard navigation order.
- 3bf03d9: The playfield's judge detail milliseconds are drawn with tabular figures, so they keep their place from hit to hit.
- 227d15a: Paint the Native playfield's SUDDEN+, HIDDEN+ and LIFT covers opaque instead of 92 % black, with faint blue diagonal stripes that move with each cover's inner edge and a line along that edge.
- 6da4308: Draw the disabled Play button in `<be-music-chart-details>` as an outline, like Auto play and Readme, while the cursor is on a folder or nothing is selected. It used to keep its filled look, only dimmed, so it still read as the button to press.
- fbb1733: Skip redundant canvas updates when a gameplay frame supplies the same playfield rectangle and unchanged display data.
- Updated dependencies: `@be-music/player-skin-sdk@0.14.0`, `@be-music/chart-model@0.13.0`

## 0.10.0

### Minor Changes

- fda931e: `<be-music-chart-score>` takes a `tempo`: its BPM readouts are multiplied by it and its STOPs divided, as a play at that tempo runs them.
- 398e668: `<be-music-readme-dialog>` takes `tabs` (the names of the texts to choose from) and `selectedTab`: with two or more tabs it shows a tab row above the text, sends `readme-tab` with the tab chosen, and keeps its height across tabs so the row stays put.

### Patch Changes

- 94b5e2d: The play settings view shows a source-qualified gauge as the Options dialog names it (`HARD (LR2)`) instead of the raw `lr2:HARD`, and the play options select shows a selected gauge that is off the skin's cycle instead of the first choice.
- 0eba217: The gameplay cabinet's stage band read `FREE PLAY` in a practice play. It now reads `PRACTICE PLAY` for a single chart that is a PRACTICE run or that a seek made practice.
- Updated dependencies: `@be-music/chart-model@0.12.0`, `@be-music/player-skin-sdk@0.13.0`

## 0.9.0

### Minor Changes

- a15f307: Draw the judge detail and the moved judgment on the Native skin, and honor charatbeatHDX BGA placement.
  
  - Draw the judge detail above the judgment word on the Native skin, and leave the judgment counts, FAST / SLOW counts and timing meter out when the runtime's `hidesJudgeCounts` is set.
  - Honor charatbeatHDX BGA placement in the Canvas playfield.
  - Move the Native skin's judgment word, combo and play label by the layout's `judgeOffsetY`.
  - The judgment display repaints its canvas only when its words change, and measures the combo's digits once per font instead of every frame.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/player-skin-sdk@0.12.0`

## 0.8.1

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-skin-sdk@0.11.1`

## 0.8.0

### Minor Changes

- 0f3c127: Add a chart score element and a README dialog.
  
  - Add `<be-music-chart-score>`, which draws a chart as a printed score: its bars in columns, bottom to top, each with its measure number, bar and beat lines, notes, long notes and mines on the play mode's lanes (5 / 7 / 10 / 14 KEY and 9 KEY), and its tempo changes and stops. `layoutChartScore(chart)` lays a resolved chart out bar by bar (measure lengths, BPM changes, stops, long notes across bar lines) with each bar's chart times, and the bars can be picked one or a run at a time (`bar-selection-change`, `chartScoreRangeTimes`). `packChartScoreColumns`, `selectChartScoreBars`, `resolveChartScoreLanes`, `resolveChartScoreColumn` and `chartScoreRowAt` are exported too.
  - `layoutChartScore(chart, { omitEmptyFirstBar: true })` leaves an empty measure 0 out so the score starts at measure 1, with `isChartScoreBarEmpty` and each bar's `soundCount` deciding what is empty. `<be-music-chart-score>`'s `previewing` also takes a run of bars (`{ first, last }`) to outline.
  - `isChartScoreBarEmpty` (and `omitEmptyFirstBar`) now reads a bar as empty when it holds nothing to play: no note, long note or mine. BGM, BGA, tempo changes and stops in a lead-in measure 0 no longer keep it on the score.
  - Add `<be-music-readme-dialog>`, a modal Basecoat dialog that shows a plain text file such as a chart's README in a fixed-width face, with its web and mail addresses as links that open in a new tab (`rel="noopener noreferrer"`). It builds text nodes and anchors from `splitLinkedText`, a new export that splits a text into runs of plain text and links, so the text is never read as HTML. The dialog sends `readme-close` from its close button, Escape and the backdrop, and `scrollTextBy(delta)` scrolls it for a host that takes the keys.
  - `<be-music-chart-details>` no longer shows the README inline under its buttons: `readText` is replaced by `readmeAvailable`, which disables the Readme button on a chart without one.
  - The play screen's difficulty plate shows an estimated difficulty with its mark (`?` from the names, `??` from the note count) and dimmed, the note-count one further (`data-estimated="names" | "notes"`).

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.11.0`

## 0.7.1

### Patch Changes

- ba20133: The result screen shows an AUTO PLAY or ASSIST tag under a player's verdict, so an AUTO or assisted play's result is no longer mistaken for a plain one.
- Updated dependencies: `@be-music/player-skin-sdk@0.10.0`

## 0.7.0

### Minor Changes

- f3900b2: Support consistent note sizing and two-player cabinet presentation.

  - Add optional `BeMusicNotesData.whiteLaneWidth`; playfield frames supply it so notes, long-note caps, and mines share a white-key-based height instead of a fixed height.
  - Draw independent players and side-playfield ghosts with separate gauges, scores, and hi-speed panels around a central BGA.
  - Use round joins for gauge and timing graphs to prevent sharp turns from producing miter spikes.
  - Add compact chart details, improve portrait controls and select filters, and keep result information grouped consistently.
  - Keep held cabinet keys filled, animate turntable indicators with chart beats and scratch input direction, and vertically center compact gauge captions. Show AUTO PLAY and GHOST PLAY above each side's judgment, including between hits and with LIFT.

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.9.0`

## 0.6.1

### Patch Changes

- 0af5f8e: The Native playfield tells the long-note kinds apart like the built-in skins:
  
  - An HCN has a zigzag centre line (the other kinds keep it straight), and a back-spin scratch has a chevron on its tail cap, so LN / CN / HCN / BSS read apart without colour.
  - A hell charge note shows a violet HELL colour before it is reached, a bright orange glow with the zigzag flowing into the judgement line while held, and a dim red with the zigzag flowing back up while draining.
  - `BeMusicNotesData` gains an optional `nowMs`, and the paint context also uses `moveTo`, `lineTo`, `closePath`, `fill`, `stroke`, `strokeStyle` and `lineWidth`.
- Updated dependencies: `@be-music/player-skin-sdk@0.8.0`

## 0.6.0

### Minor Changes

- 2356da2: Add a `cabinet` property to `be-music-gameplay-hud`: a landscape play in the standard layout is arranged as the skin SDK's cabinet layout, with the score graph, stage band, players, judgement panel, BPM and tempo, and the play information behind an Info button.

### Patch Changes

- abb0a9d: The play settings panel names the lowest auto-shift gauge as LR2 does under LR2 rules (GROOVE, and EASY for ASSIST EASY), since gauge auto-shift now works under every ruleset (#933).
- 46f7786: The Basecoat theme names the system faces instead of Geist, which no host loaded, so text no longer depends on a locally installed font.
- Updated dependencies: `@be-music/player-skin-sdk@0.7.0`

## 0.5.0

### Minor Changes

- 100ff94: `be-music-preview-select` and `be-music-preview-start` gain an `autoPlay` property: set, they show an **AUTO** checkbox (in the list's header, under the play button) whose change emits the new `auto-play-change` event. Unset, nothing changes.
- 8710db8: The preview's lanes now reach down to just above the video controls without running under them: on a phone held upright they stopped well short, and on a phone held sideways (SP or DP) the judgement line sat under the seek bar. `resolvePreviewPortrait` and the new `previewJudgementInset` keep clear only the controls' height on the smallest (320 px) phone and a 16 px gap; `PREVIEW_CONTROLS_CSS_HEIGHT` is exported with it. `be-music-preview-hud` also puts the controls along the bottom of the screen rather than the stage, so a stage letterboxed into the screen keeps them off its lanes.
- 7d04409: `be-music-preview-start` gains a `load` mode (a download icon and "Load") and a `caption` property, a line of small type under the label such as the file the button loads.

## 0.4.0

### Minor Changes

- dd39de0: `be-music-preview-hud` shows a **Back** button under the play button of a paused play; it emits `quit-request`.
- ba88581: `be-music-preview-hud` gains a `stageTapPauses` property (on by default). Turned off, the stage takes no clicks, so only the controls bar pauses the play; the embed turns it off while the viewer plays.

## 0.3.0

### Minor Changes

- c314b06: Display decoded title artwork in the Native decide heading while retaining accessible title text and the fallback for missing images.
- df58b33: Render per-plane BGA opacity and all NONSTOP stage stacks in Canvas playfields, combining chart opacity, stage crossfades and inherited Canvas alpha while restoring the caller's alpha after drawing.
- d61020f: Apply per-plane BGA origins when painting cropped images, preserving chart-authored placement through Canvas skins and NONSTOP stage stacks.

### Patch Changes

- 5da9159: Draw a white centre line down long-note bodies, the long-note shape the built-in skins share, so the Native skin matches Synesthesia and Plain. The line fades out after an early release.
- a69f267: Show the declared generic key count and keyboard identity in gameplay facts.
- 6a37426: Composite the optional second BGA overlay above the first in shared playfield painting, preserving both in Native and Canvas skins and keeping POOR replacement and overlay modes.
- Updated dependencies: `@be-music/player-skin-sdk@0.6.0`

## 0.2.0

### Minor Changes

- cf6ed23: Add `@be-music/player-ui`, Lit Web Components for a player's HTML screens and playfield, with typed presentation properties, semantic events and explicit registration:
  
  - Screens and panels: collection browsing with search (marking a `?` chart filter expression that does not parse and showing why), decide and result screens, and the gameplay HUD panels and play settings, a two-player play's 2P player and a paused indicator included. They lay out from each element's own width, so a narrow column stacks on its own.
  - Playfield components that each draw on a canvas the size of their part of the stage: `be-music-bga` (overlay-mode POOR images above the normal layers), `be-music-lanes`, `be-music-notes` (with mines, measure lines, each side's LIFT and the CONSTANT note fade), `be-music-lane-covers`, `be-music-judge-line`, `be-music-bombs` and `be-music-judgment-display` (the combo in tabular figures under a judgment that keeps it, and a flashing GREAT for a PGREAT), placed on the letterboxed stage by `be-music-playfield`. `resolvePlayfieldParts`, `paintPlayfieldParts` and the `BeMusicPlayfieldCanvasElement` base class are exported.
  - Preview components: `be-music-playback-controls` (play / pause, a thin seek bar that seeks while dragged, time, mute with a volume slider, full screen), `be-music-preview-hud` (a centred play button while paused, a click on the picture to play or pause, the course title and stage progress, controls hidden while the host sets `controlsHidden`), `be-music-preview-select` (chart rows with pictures from `images`, and `courses` with their kinds and stages, disabling courses whose charts are missing) and `be-music-preview-start`, with the `seek-request`, `volume-change` and `fullscreen-request` events, the `formatPlaybackTime`, `resolveSeekTarget` and `resolveGameplayPanels` helpers, the `LibraryCourse` type, and the preview layout (`resolvePreviewBGARect`, `resolvePreviewInfoBox`): the largest BGA right of the lanes with the chart's facts beside or under it, or across the top of a tall stage.
  
  The elements ship headless: their own styles cover layout, sizing and scrolling, and the look comes from a theme. `defineBeMusicElements(registry, { theme })` adds a theme's style sheets to every element (`setBeMusicTheme` sets it afterwards), and the `@be-music/player-ui/themes/basecoat` subpath exports `basecoatTheme`, which styles them with Basecoat from the page's Basecoat tokens. Spacing and type read `--be-music-*` custom properties, the product line over a title is an `eyebrow` slot, and screens expose `header`, `eyebrow`, `title`, `search`, `folder`, `columns`, `progress`, `stat`, `actions`, `chart-panel` and `row-kind` parts. `BeMusicTheme` and `BeMusicElementsOptions` are exported types.

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.5.0`
