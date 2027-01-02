# @be-music/player-ui

## 0.13.1

### Patch Changes

- df29411: Name the icon of the Registry's category Be-Music Registry, as the select screen does.
- Updated dependencies: `@be-music/player-skin-sdk@0.21.1`

## 0.13.0

### Minor Changes

- 0f4d1ca: The playfield component and `resolvePlayfieldParts` support a preview mode with lane dividers and a note-height judge line behind notes. In 9 KEY, the note stripe aligns with the center of the line.

  Preview BGA and chart details adapt to available space. The segmented gauge marks the clear threshold and keeps the native meter accessible. Use `PREVIEW_WIDE_RATIO` to switch skin layouts at the same aspect ratio as the HUD.

  Pass `sections` to `be-music-preview-select` or the playback controls’ playlist to group charts under sticky headings. Rows omit titles and artists that match the `BeMusicPreviewSection` heading.

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.21.0`

## 0.12.2

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.20.0`

## 0.12.1

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.19.0`

## 0.12.0

### Minor Changes

- 316beb6: `be-music-playback-controls` and `be-music-preview-hud` have a playlist. Set `playlist` (`BeMusicPlaylist`: the heading, the charts or courses, and the one playing) in the controls' `data` or on the HUD, and a button left of the gear opens the list over the play. A row requests its chart or course (`activate-request`), and Back to list requests leaving the play (`quit-request`). Without `playlist` there is no button. `playlistOpen`, `menuOpen` and `closeMenu()` on the controls let a host that takes Escape first close whichever menu is open.
  
  The options menu is translucent and blurs the play behind it, as the playlist does, and its labels take the text's full colour. It now takes the focus when it opens, so Escape closes it without a click inside it first.
  
  `be-music-preview-select` shows more of each chart: the difficulty it names, the keys, the BPM, the notes, the length and whether it has long notes, STOPs or mines. A course's row sums up its stages. The playlist's rows show the same.
- 47c96cd: Draw a chart's `#VIDEOFILE` under the other BGA images in the playfield's BGA part.

### Patch Changes

- dd8cf08: Update the Basecoat theme to Basecoat 1.5.2. Selects on narrow screens now use 16px text, the size the text fields there already had.
- 6210ac0: A course's row in the chart list names its kind before its stages (`EXPERT · 4 stages`), where the badge only told a dan course from the others.
- 16998da: Show a triangle before the label of every folded section, turned down while it is open. The Basecoat theme and the narrow layouts hid the browser's own, so the folder filter, the play settings, the play menu and the play information looked like plain text.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/player-skin-sdk@0.18.0`

## 0.11.0

### Minor Changes

- 5a26a88: `be-music-chart-list` shows a folder's icon in place of the `DIR` badge, named for screen readers by what the folder lists: a folder, a Bemuse server, a difficulty table, a Registry Artist, Team or Package, or a category of the built-in select screen (Library, Favorites, Recent, Challenges, Rivals, Level, Courses, Records, Added from, Creators, Folders and servers and Discover the Registry). The heading bars of the search results get a rule, and the bar listed while more of a folder is read a turning loader.
  
  A chart's row shows what its folder says of it (an entry's `note`) before the artist.
  
  Render only the visible rows, nearby entries and the selected row in large chart lists to keep scrolling responsive.
- cfe22e6: `be-music-chart-score` colours a 9 KEY chart lane by lane: the notes, long notes and lanes take the colours of the nine buttons, as in the playfield, instead of the white and blue of the keys-and-scratch modes. `ChartScoreLane` carries the lane's `button`, and the `--be-music-chart-score-button-*` custom properties (`white`, `yellow`, `green`, `blue`, `red`) set the colours.
- 37b8b4f: `be-music-chart-list` lights the player's and an opponent's clear lamps on a chart's row, and `be-music-chart-details` shows the player's place, the clear rate and the opponent's score, through their new `bestRecord` and `scoreboard` properties. `be-music-select-screen` hands both on from its frame.
- 895ed3d: The select screen has controls that filter the open folder: by text, by source or folder name, by the limits of the initial BPM, the note count and the chart level, by clear lamp and DJ level, and Playable only. It emits `folder-filter-change` when users edit or clear them.
  
  When Playable only hides matching charts that need a connection, the screen shows how many, and players can show unplayable charts again without losing the other filters. It also shows the controller menu.
- e5fb7b7: `be-music-notes` and `be-music-playfield` draw `frame.invisibleNotes`, the notes that only sound, as green bars under the notes to hit.
- 4edadee: Count an empty POOR once. Under LR2 the BP counted each twice, and the notes judged, the pacemaker and the combo breaks counted them as notes. The panels of both players now read the counts the runtime gives, and `resolveGameplayPanels` returns the combo breaks as `comboBreaks`.
- 525390b: Show the Long Note Override in the play settings panel.
- 58e0a87: `be-music-playback-controls` and `be-music-preview-hud` have a gear left of the full-screen button that opens an options menu. Set `autoPlay` for an AUTO checkbox (`auto-play-change`), and `options` in the controls' `data`, or `playbackOptions` on the HUD, for the key sounds, the BGM, the invisible notes and a hi-speed slider from 1x to 10x (`playback-option-change`). Without either there is no gear.
- e5fb7b7: `be-music-preview-hud` shows a centred spinner with the loaded share while the play loads its samples and BGA (`stage: 'loading'`). Style or hide it through the `buffering` part.
- d581a7c: The gameplay HUD names the 2P player (`BeMusicSecondPlayerRuntime.name`, such as a rival ghost's): the cabinet's 2P plate shows it in place of Player 2P, held to the 1P plate's width, and the compact HUD's 2P block in place of 2P.

### Patch Changes

- 3751e51: Use Basecoat's components in the DOM player screens: the decide screen's loading bar is Basecoat's progress bar instead of a native `<progress>`, the seek and volume sliders take Basecoat's range style (thumb ring and disabled look), and the judgment table is a Basecoat `.table` that keeps its compact rows.
- 2c52c0c: `basecoatTheme` carries only the Basecoat components the elements use instead of all of Basecoat: its stylesheet, which ships inside the JavaScript, shrinks from about 222 KB to 92 KB (22 KB to 10 KB gzipped). The elements look the same.
- e9772ae: A BGA video drawn by a DOM playfield, such as the embed preview, is no longer squeezed into the square BGA frame: it keeps its aspect, centered over black, as the built-in view draws it.
- 8bc36a7: The playfield draws 9 KEY notes as round, glossy bars in the colours of the nine buttons, instead of the flat white and blue bars of the keys-and-scratch modes. The lanes, their key beams and their hold marks take the same colours, and the keys under the judgement line are round instead of square. A line across a note's middle marks its judgement position, which the note is centred on; mines, potions and invisible notes are centred too.
- 071bc57: Show the ruleset `dx` as DX Mode in the play settings.
- b82132b: Draw the foot pedal's lane in lime, with a flat plate under it instead of a key.
- b9e0220: Count only the notes the player scores in the chart score's note counts: a FREE ZONE of `17` / `27` is drawn but not counted, and a KaleidBeat `SF`–`SI` zone counts once without the scratch notes inside it. `be-music-notes` and `be-music-playfield` draw `frame.freeZones` as a band under the notes.
- 9cdc420: The icon-only buttons of `be-music-playback-controls` (play / pause, mute, options, full screen) and the paused preview's play button name themselves in a tooltip on hover, as their `aria-label` does for screen readers. The Basecoat theme now includes Basecoat's tooltip, with a point toward its button as in the services' tooltips.
- 41d381e: The DOM playfield dropped frames on dense charts because every part canvas cleared and repainted each frame. A part now repaints only when its data changed (a still BGA image counts as unchanged; a video or keyed layer still repaints), hides its canvas while it has nothing to draw so the browser does not composite an empty layer, and the judgment display sets the canvas font only when it changes.
- e5552d5: The playfield paints a KaleidBeat potion in the mine's colours inverted, a teal edge with a light core.
- b192488: The playfield marks a charge note to let go of at its end with a solid triangle on its tail, so it does not look like a note to hit, and draws an HLN's tail as faint as an LN's, since nothing is judged there. The triangle and the back-spin chevron are lime inside a dark rim and point down at the tail: the white chevron pointing up blended into the white notes beside it and was hard to see on a lit key beam.
- 1be3f31: Show chart modes, difficulty, clear lamps and playability in selection details and expose them to assistive technology, with a note when a chart requires a connection or its release is unavailable. Offer details for unresolved charts and missing course stages while keeping retries available.
- Updated dependencies: `@be-music/player-skin-sdk@0.17.0`, `@be-music/chart-model@0.14.0`

## 0.10.3

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.16.0`

## 0.10.2

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.15.0`

## 0.10.1

### Patch Changes

- ec49b20: Dim unavailable Bemuse server rows in the Native skin and announce their disabled state while keeping them in the keyboard navigation order.
- b90a3ad: The playfield's judge detail milliseconds are drawn with tabular figures, so they keep their place from hit to hit.
- a6569e7: Paint the Native playfield's SUDDEN+, HIDDEN+ and LIFT covers opaque instead of 92 % black, with faint blue diagonal stripes that move with each cover's inner edge and a line along that edge.
- d7a4fb5: Draw the disabled Play button in `<be-music-chart-details>` as an outline, like Auto play and Readme, while the cursor is on a folder or nothing is selected. It used to keep its filled look, only dimmed, so it still read as the button to press.
- e49a3d0: Skip redundant canvas updates when a gameplay frame supplies the same playfield rectangle and unchanged display data.
- Updated dependencies: `@be-music/player-skin-sdk@0.14.0`, `@be-music/chart-model@0.13.0`

## 0.10.0

### Minor Changes

- 63d8264: `<be-music-chart-score>` takes a `tempo`: its BPM readouts are multiplied by it and its STOPs divided, as a play at that tempo runs them.
- 833248f: `<be-music-readme-dialog>` takes `tabs` (the names of the texts to choose from) and `selectedTab`: with two or more tabs it shows a tab row above the text, sends `readme-tab` with the tab chosen, and keeps its height across tabs so the row stays put.

### Patch Changes

- 6587aa7: The play settings view shows a source-qualified gauge as the Options dialog names it (`HARD (LR2)`) instead of the raw `lr2:HARD`, and the play options select shows a selected gauge that is off the skin's cycle instead of the first choice.
- 8233b2b: The gameplay cabinet's stage band read `FREE PLAY` in a practice play. It now reads `PRACTICE PLAY` for a single chart that is a PRACTICE run or that a seek made practice.
- Updated dependencies: `@be-music/chart-model@0.12.0`, `@be-music/player-skin-sdk@0.13.0`

## 0.9.0

### Minor Changes

- 5f343fc: Draw the judge detail and the moved judgment on the Native skin, and honor charatbeatHDX BGA placement.
  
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

- e7926a5: Add a chart score element and a README dialog.
  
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

- 0e9771e: The result screen shows an AUTO PLAY or ASSIST tag under a player's verdict, so an AUTO or assisted play's result is no longer mistaken for a plain one.
- Updated dependencies: `@be-music/player-skin-sdk@0.10.0`

## 0.7.0

### Minor Changes

- b8c1b0e: Support consistent note sizing and two-player cabinet presentation.

  - Add optional `BeMusicNotesData.whiteLaneWidth`; playfield frames supply it so notes, long-note caps, and mines share a white-key-based height instead of a fixed height.
  - Draw independent players and side-playfield ghosts with separate gauges, scores, and hi-speed panels around a central BGA.
  - Use round joins for gauge and timing graphs to prevent sharp turns from producing miter spikes.
  - Add compact chart details, improve portrait controls and select filters, and keep result information grouped consistently.
  - Keep held cabinet keys filled, animate turntable indicators with chart beats and scratch input direction, and vertically center compact gauge captions. Show AUTO PLAY and GHOST PLAY above each side's judgment, including between hits and with LIFT.

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.9.0`

## 0.6.1

### Patch Changes

- 7575263: The Native playfield tells the long-note kinds apart like the built-in skins:
  
  - An HCN has a zigzag centre line (the other kinds keep it straight), and a back-spin scratch has a chevron on its tail cap, so LN / CN / HCN / BSS read apart without colour.
  - A hell charge note shows a violet HELL colour before it is reached, a bright orange glow with the zigzag flowing into the judgement line while held, and a dim red with the zigzag flowing back up while draining.
  - `BeMusicNotesData` gains an optional `nowMs`, and the paint context also uses `moveTo`, `lineTo`, `closePath`, `fill`, `stroke`, `strokeStyle` and `lineWidth`.
- Updated dependencies: `@be-music/player-skin-sdk@0.8.0`

## 0.6.0

### Minor Changes

- f6d9d94: Add a `cabinet` property to `be-music-gameplay-hud`: a landscape play in the standard layout is arranged as the skin SDK's cabinet layout, with the score graph, stage band, players, judgement panel, BPM and tempo, and the play information behind an Info button.

### Patch Changes

- 0df8b03: The play settings panel names the lowest auto-shift gauge as LR2 does under LR2 rules (GROOVE, and EASY for ASSIST EASY), since gauge auto-shift now works under every ruleset (#933).
- 1edf0e3: The Basecoat theme names the system faces instead of Geist, which no host loaded, so text no longer depends on a locally installed font.
- Updated dependencies: `@be-music/player-skin-sdk@0.7.0`

## 0.5.0

### Minor Changes

- 09f608e: `be-music-preview-select` and `be-music-preview-start` gain an `autoPlay` property: set, they show an **AUTO** checkbox (in the list's header, under the play button) whose change emits the new `auto-play-change` event. Unset, nothing changes.
- 66774dc: The preview's lanes now reach down to just above the video controls without running under them: on a phone held upright they stopped well short, and on a phone held sideways (SP or DP) the judgement line sat under the seek bar. `resolvePreviewPortrait` and the new `previewJudgementInset` keep clear only the controls' height on the smallest (320 px) phone and a 16 px gap; `PREVIEW_CONTROLS_CSS_HEIGHT` is exported with it. `be-music-preview-hud` also puts the controls along the bottom of the screen rather than the stage, so a stage letterboxed into the screen keeps them off its lanes.
- c3ed85d: `be-music-preview-start` gains a `load` mode (a download icon and "Load") and a `caption` property, a line of small type under the label such as the file the button loads.

## 0.4.0

### Minor Changes

- 233cefd: `be-music-preview-hud` shows a **Back** button under the play button of a paused play; it emits `quit-request`.
- 981a5b4: `be-music-preview-hud` gains a `stageTapPauses` property (on by default). Turned off, the stage takes no clicks, so only the controls bar pauses the play; the embed turns it off while the viewer plays.

## 0.3.0

### Minor Changes

- f0eecc3: Display decoded title artwork in the Native decide heading while retaining accessible title text and the fallback for missing images.
- a7f1be2: Render per-plane BGA opacity and all NONSTOP stage stacks in Canvas playfields, combining chart opacity, stage crossfades and inherited Canvas alpha while restoring the caller's alpha after drawing.
- b78239d: Apply per-plane BGA origins when painting cropped images, preserving chart-authored placement through Canvas skins and NONSTOP stage stacks.

### Patch Changes

- 639d4e3: Draw a white centre line down long-note bodies, the long-note shape the built-in skins share, so the Native skin matches Synesthesia and Plain. The line fades out after an early release.
- 7296a08: Show the declared generic key count and keyboard identity in gameplay facts.
- 130da51: Composite the optional second BGA overlay above the first in shared playfield painting, preserving both in Native and Canvas skins and keeping POOR replacement and overlay modes.
- Updated dependencies: `@be-music/player-skin-sdk@0.6.0`

## 0.2.0

### Minor Changes

- b5c2d3f: Add `@be-music/player-ui`, Lit Web Components for a player's HTML screens and playfield, with typed presentation properties, semantic events and explicit registration:
  
  - Screens and panels: collection browsing with search (marking a `?` chart filter expression that does not parse and showing why), decide and result screens, and the gameplay HUD panels and play settings, a two-player play's 2P player and a paused indicator included. They lay out from each element's own width, so a narrow column stacks on its own.
  - Playfield components that each draw on a canvas the size of their part of the stage: `be-music-bga` (overlay-mode POOR images above the normal layers), `be-music-lanes`, `be-music-notes` (with mines, measure lines, each side's LIFT and the CONSTANT note fade), `be-music-lane-covers`, `be-music-judge-line`, `be-music-bombs` and `be-music-judgment-display` (the combo in tabular figures under a judgment that keeps it, and a flashing GREAT for a PGREAT), placed on the letterboxed stage by `be-music-playfield`. `resolvePlayfieldParts`, `paintPlayfieldParts` and the `BeMusicPlayfieldCanvasElement` base class are exported.
  - Preview components: `be-music-playback-controls` (play / pause, a thin seek bar that seeks while dragged, time, mute with a volume slider, full screen), `be-music-preview-hud` (a centred play button while paused, a click on the picture to play or pause, the course title and stage progress, controls hidden while the host sets `controlsHidden`), `be-music-preview-select` (chart rows with pictures from `images`, and `courses` with their kinds and stages, disabling courses whose charts are missing) and `be-music-preview-start`, with the `seek-request`, `volume-change` and `fullscreen-request` events, the `formatPlaybackTime`, `resolveSeekTarget` and `resolveGameplayPanels` helpers, the `LibraryCourse` type, and the preview layout (`resolvePreviewBGARect`, `resolvePreviewInfoBox`): the largest BGA right of the lanes with the chart's facts beside or under it, or across the top of a tall stage.
  
  The elements ship headless: their own styles cover layout, sizing and scrolling, and the look comes from a theme. `defineBeMusicElements(registry, { theme })` adds a theme's style sheets to every element (`setBeMusicTheme` sets it afterwards), and the `@be-music/player-ui/themes/basecoat` subpath exports `basecoatTheme`, which styles them with Basecoat from the page's Basecoat tokens. Spacing and type read `--be-music-*` custom properties, the product line over a title is an `eyebrow` slot, and screens expose `header`, `eyebrow`, `title`, `search`, `folder`, `columns`, `progress`, `stat`, `actions`, `chart-panel` and `row-kind` parts. `BeMusicTheme` and `BeMusicElementsOptions` are exported types.

### Patch Changes

- Updated dependencies: `@be-music/player-skin-sdk@0.5.0`
