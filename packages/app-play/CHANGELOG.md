# @be-music/app-play

## 0.7.0

### Minor Changes

- 2635ca4: Add **BPM change warning (AC)** to Debug Menu → Play options, saved with the other settings and described in the Help.
- 5ca7a35: Replay a whole course from its course replay: dropping a `*.bmcourse.json` (or picking it with Open files) plays the recorded run back as its course once every stage chart is loaded, each stage from its own replay with its recorded carry-in, showing each stage's result and the course result, and stopping where the run stopped. A NONSTOP run plays its stitched replay as one chart. A course replay keeps no record, saves no replay and submits nothing to the Leaderboard, and a dialog lists the stage charts that are missing. A dropped `*.bmplay.json` whose chart is not loaded now names it in the same dialog and returns to the select screen, instead of leaving the screen blank.
- a229ae7: Add the embed page `/embed/?track=<URL>`, a preview of a chart archive for iframes. A track with several charts lists them with each chart's `#STAGEFILE` (or its `#BANNER`), a single chart (or the one `&chart=<file name or path>` names) waits behind a play button, and the chart plays in AUTO with the lanes on the left and the BGA as large as fits beside them (above them on a tall screen), with the play status beside or under it. Video-player controls (a thin seek bar, mute with a volume slider, full screen, a click on the picture to play or pause, keyboard shortcuts) fade out with the pointer after 3 seconds without input during a play. A progress bar shows the download and the reading of the charts. Like a video, the preview plays its sound with an iPhone or iPad in silent mode. A play ends back on the list, or on a replay button.
  LR2 and beatoraja course files inside the archive can be previewed with `course` and an optional `courseName`: EXPERT and GRADE stages play in order with carried gauge and combo, and LR2 NONSTOP courses are stitched as in the player.
- a58d1f8: Add **Local data…** to Debug Menu → Library & records: a read-only view of what the player keeps in this browser (its `localStorage` keys, its IndexedDB databases with their records, and the storage estimate), with each value shown on demand and a replay slot's compressed replay readable as JSON.
- 03b83ad: Add LR2's RANDOM MIX bar to MY COURSES and MY NONSTOP: deciding it draws a course from the library by the RANDOM MIX settings in the key filter's key mode and plays it (AUTO plays it on AUTO), keeping the draw as the folder's newest course `RANDOM MIX` until the next draw replaces it. The settings are edited with an LR2 skin's buttons 260-266 or in Debug Menu → Course → My courses…, and are kept in this browser with the courses.
- 94f9c9e: Keep up to four replays per chart and per course in the browser, as beatoraja does: save a play into a slot on its result screen (keys 1-4, a beatoraja skin's replay buttons, or the replay-slot card on the built-in, Native and LR2 skins), give each slot an auto-save rule in Debug Menu → Library & records → Replay slots (by default slot 1 keeps the best EX score, slot 2 the best clear lamp, slot 3 the fewest BP and slot 4 the latest play), and replay a slot from the select screen. Replays are stored gzip-compressed in their own IndexedDB database (`be-music-replays`) under a 500 MB budget; past it the lowest-scoring replays are removed first.
- 201ae7b: With Submit to Leaderboard on, a play at another tempo (finished or given up with ESC), a course run with a stage at another tempo and a run of a made or random course are now sent instead of skipped, and the status line says when the Leaderboard stored one without ranking it (#788). Fully AUTO plays and replay playback are still not sent.
- 9e0647e: Offer Native (DOM screens around a canvas playfield) alongside the Canvas skins in the built-in skin picker. Search shortcuts go to its search input, and the double-click fullscreen toggle and the phone's first-tap fullscreen work on its screens.
  Group skin settings into Built-in, LR2 and beatoraja tabs and confirm detected skin imports before switching, keeping the current skin when canceled while still importing dropped charts.
- e934280: Replace lil-gui with Tweakpane throughout the Debug Menu and skin configuration. Use native action buttons, read-only multiline status monitors, an FPS history graph, mutable theme lists, and tabbed skin options with 2D position controls. Preserve remembered folder states, live settings, play-time locks, and recording feedback.

### Patch Changes

- 9f83406: Display `????` in the judgment ruleset selector and store new best records under `____`.
- 60932b8: The player's HTML chrome (dialogs, buttons, cards, inputs, the embed overlay, drop, help, search and the Debug Menu) uses Basecoat and its primary and destructive colors, the same components as the other services, instead of the old gold accent. The playfield stays on the skin.
- 6903059: Allow intended-placement NONSTOP courses to include bmson stages and identify the mixed stitched play as a bmson chart.
- 3a3ef79: Type `?` and an SQL filter in the select screen's search to list the charts it selects, such as `?level >= 12 AND score.clear < 5` (beatoraja's random-course filters, with `score.` and `information.` columns). While the filter does not parse, the search field is marked and the reason shows under it. Random courses now filter by the player's best records too.
- fb90fc1: Remember every Debug Menu setting immediately, and restore it after Safari deletes script-written storage. Keep reset retries across visits, prevent late responses from reverting edits, and persist individual skin resets.
  Move settings, best records and saved courses from the former demo storage namespace to the player's without overwriting current data.
- 6868e94: A single play quit with ESC is now saved as a FAILED play, as LR2 and beatoraja save one, and sent to the Leaderboard: before, it returned to select with no record. Every play's BP now also counts the notes it never judged, so a play that dies early no longer lowers the best BP; existing records are left as they are.
- 6c4364b: Wire LR2 and beatoraja theme stop sounds into gameplay so failed stages play their stop cue.
- cc5b7a5: beatoraja Lua skins spend less time per frame: the bundled fengari-web is patched to clear Lua stack slots by assignment instead of `delete`, which left the stack array holey on every call and return. Evaluating ModernChic's per-frame Lua functions takes about 2.3x less time on the play skin and 3.2x less on the music select skin.
- cdb3d45: Show the shared service footer on the player's start screen, and leave the help overlay's build line at the bottom of that dialog.
- 087b585: Rework the Help:
  
  - Usage covers Native, the 2P seventh key, PMS keys, the lane cover keys, seeking, courses and saved settings. It had still listed two built-in skins and six 2P keys.
  - A new Options tab describes every Debug Menu control folder by folder, the play options included, and when each control appears.
  - Open source lists the third-party packages the build actually includes, read from the bundled modules (with the stylesheet's frameworks and the served ffmpeg core), instead of walking dependencies: packages it missed (Lit, fengari, alien-signals, Tailwind CSS, Basecoat) are listed, type-only and tree-shaken packages are not, and packages that publish no LICENSE file show their upstream text (@ffmpeg/core's says where its GPL source is). Each license text starts folded, and the list loads when the tab opens.
- 6119bda: Keep successful random-course draws as fixed bars in their source folders, with local timestamps and unique identifiers, so the same stages can be played again. Retain the latest 100 draws for the session and return the cursor to the new bar.
- 69c866b: Skin system stays available during a play and swaps the drawing family without ending the chart, and so does dropping an LR2 or beatoraja skin during a play; a drop that also brings charts still returns to the select screen. The other skin controls stay disabled during a play, and the select screen uses the new family when the play returns.
- c8ec78f: Debug Menu's **Auto judge timing** picks OFF, beatoraja's calibration, or LR2's ON or SILENT under every judge ruleset, and **Judge timing (ms)** is the timing both move. The Help describes the modes (#777).
- 3d69d0c: Add a Debug Menu Audio switch, Peak gain (next play), that stays off until it is turned on for the visit.
- 03e519f: Starting a chart with a lane option that does not fit it (for example beatoraja CONVERGE on a 7KEY chart) no longer leaves the play screen black: a dialog names the option, and closing it goes back to the select screen to change it.
- b02125e: Expose every new play option in Debug Menu with saved preferences, offering each ruleset its own choices and locking the ones a running play cannot change: HS-FIX including START BPM (kept in sync with the select screens), the four AC 34 display-area information choices and the per-side cover settings, independent AUTO SCRATCH sides, the source-specific LEGACY NOTE and LN REMOVE, AC 34's A-SCR & LEGACY NOTE preset in one action, EX-HARD for beatoraja and AC rules with HAZARD labelled apart, ASSIST EASY for beatoraja and ASSISTED EASY for AC rules, and the other judgment, hi-speed, view, arrangement, modifier, gauge, battle and PRACTICE options.
  The options that only transform the chart or the view are offered under every judge ruleset and kept when Judgment windows changes: HS-FIX CONSTANT, CLASSIC / Normal / FLOATING HI-SPEED and the fixed display area, scroll and mine modifiers, both EXTRAs, 7 TO 9, BATTLE AS / D-BATTLE / SP TO DP, the source-specific lane options, SYNCHRONIZE / SYMMETRY RANDOM, M-RAN, and Reuse previous arrangement (for a play under the same rules). Choices the new ruleset does not support are reset (#774).
  A replay restores each recorded AUTO SCRATCH side on its own, and an older replay's combined switch applies to both sides.
  A battle mode plays on the converted chart's LR2 play skin, PRACTICE starts again after each run, and a two-player result stays out of the records and the Leaderboard while its replay is still saved.
- 25d98d1: Drop the hidden Phantom and Lattice skins and the "Add Lattice" button. "Add skin" (a skin module from a URL) stays hidden behind `ADD_SKIN_ENABLED`.
- fa50452: Add a persistent Audio mute switch that silences all player sounds while retaining the master volume setting.
- e3f39cc: Keep bulk chart imports, ZIP expansion, and WSOLA time stretching off the main thread. Add a persistent Debug Panel CPU worker setting, defaulting to half the browser-reported logical CPU count, rounded down with a minimum of one.
  
  Add a persistent Tempo enable switch that bypasses the saved percentage when off, and make WSOLA the default and first keep-pitch algorithm.
- Updated dependencies [b56b8dc]
- Updated dependencies [c9cd278]
- Updated dependencies [22a24ff]
- Updated dependencies [77c3255]
- Updated dependencies [bc66e1b]
- Updated dependencies [94911ea]
- Updated dependencies [3844df0]
- Updated dependencies [08820b0]
- Updated dependencies [54981cd]
- Updated dependencies [08820b0]
- Updated dependencies [94911ea]
- Updated dependencies [a0c2133]
- Updated dependencies [b56b8dc]
- Updated dependencies [e3f39cc]
- Updated dependencies [a41a3f3]
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [d50aba4]
- Updated dependencies [044639f]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [6903059]
- Updated dependencies [aea3670]
- Updated dependencies [5a02c84]
- Updated dependencies [5a02c84]
- Updated dependencies [5a02c84]
- Updated dependencies [1a2fe47]
- Updated dependencies [8c5f5a2]
- Updated dependencies [5e62b9b]
- Updated dependencies [7866295]
- Updated dependencies [c05c4ac]
- Updated dependencies [d85f336]
- Updated dependencies [7866295]
- Updated dependencies [6fa3e7f]
- Updated dependencies [1a2fe47]
- Updated dependencies [9e0647e]
- Updated dependencies [9f83406]
- Updated dependencies [ac49b71]
- Updated dependencies [e5d792f]
- Updated dependencies [6903059]
- Updated dependencies [2635ca4]
- Updated dependencies [6c403cf]
- Updated dependencies [3a3ef79]
- Updated dependencies [6c4364b]
- Updated dependencies [e273c28]
- Updated dependencies [69c866b]
- Updated dependencies [ec36dcc]
- Updated dependencies [c05c4ac]
- Updated dependencies [d85f336]
- Updated dependencies [087b585]
- Updated dependencies [a24ea06]
- Updated dependencies [3d69d0c]
- Updated dependencies [03e519f]
- Updated dependencies [b02125e]
- Updated dependencies [d50aba4]
- Updated dependencies [ae0ef27]
- Updated dependencies [25d98d1]
- Updated dependencies [94f9c9e]
- Updated dependencies [087b585]
- Updated dependencies [cbdf342]
- Updated dependencies [9f83406]
- Updated dependencies [6903059]
- Updated dependencies [6859fe3]
- Updated dependencies [aeab492]
- Updated dependencies [e672fc3]
- Updated dependencies [3a3ef79]
- Updated dependencies [96c33a6]
- Updated dependencies [a3717ad]
- Updated dependencies [a22630d]
- Updated dependencies [3508315]
- Updated dependencies [d50aba4]
- Updated dependencies [2314803]
- Updated dependencies [2e5a4bc]
- Updated dependencies [087b585]
- Updated dependencies [087b585]
- Updated dependencies [9586509]
- Updated dependencies [9f83406]
- Updated dependencies [3a3ef79]
- Updated dependencies [6c4364b]
- Updated dependencies [908800a]
- Updated dependencies [a22630d]
- Updated dependencies [b02125e]
- Updated dependencies [a252944]
- Updated dependencies [94f9c9e]
- Updated dependencies [087b585]
- Updated dependencies [9f83406]
- Updated dependencies [8a6ffa4]
- Updated dependencies [aea3670]
- Updated dependencies [d50aba4]
- Updated dependencies [33d8d93]
- Updated dependencies [3a3ef79]
- Updated dependencies [1fbfd93]
- Updated dependencies [cffc1a2]
- Updated dependencies [eac5f28]
- Updated dependencies [cdb3d45]
- Updated dependencies [6665093]
- Updated dependencies [8eb12ae]
- Updated dependencies [04deb2a]
- Updated dependencies [02915a8]
- Updated dependencies [6c4364b]
- Updated dependencies [b02125e]
- Updated dependencies [cbdf342]
- Updated dependencies [94f9c9e]
- Updated dependencies [ee73340]
- Updated dependencies [9f83406]
- Updated dependencies [6c4364b]
- Updated dependencies [2539f4d]
- Updated dependencies [488b4b7]
- Updated dependencies [29b5c96]
- Updated dependencies [9cd50d4]
- Updated dependencies [b18d5f8]
- Updated dependencies [04deb2a]
- Updated dependencies [eac5f28]
- Updated dependencies [818702e]
- Updated dependencies [75aa2ef]
  - @be-music/skin-beatoraja@0.5.0
  - @be-music/player-engine@0.11.0
  - @be-music/player-browser@0.12.0
  - @be-music/chart-model@0.7.0
  - @be-music/chart-parser@0.5.0
  - @be-music/chart-source@0.5.0
  - @be-music/player-scene-model@0.3.0
  - @be-music/skin-lr2@0.4.0
  - @be-music/player-skin-sdk@0.5.0
  - @be-music/service-web-theme@0.3.0
  - @be-music/shared-utils@0.6.0

## 0.6.1

### Patch Changes

- e5f265d: Display the build timestamp and source revision in the start-card and help footers without covering the playfield.
  
  Rename the package from `@be-music/player-web-demo` to `@be-music/app-play` to identify its role consistently. Update imports and package filters to the new name.
- eee170f: Use chart-based navigation, image, and best-record names, and replay terminology for saved recording data and controls. Update the test hook to expose chart bars and chart counts consistently.
  
  Align help, course messages, loading statuses, and replay controls with the chart and replay vocabulary.
- Updated dependencies [eee170f]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [7ecbda2]
- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [eee170f]
- Updated dependencies [e5f265d]
  - @be-music/skin-beatoraja@0.4.0
  - @be-music/chart-model@0.6.0
  - @be-music/chart-parser@0.4.0
  - @be-music/chart-source@0.4.0
  - @be-music/skin-lr2@0.3.0
  - @be-music/player-engine@0.10.0
  - @be-music/player-browser@0.11.0
  - @be-music/player-scene-model@0.2.0
  - @be-music/player-skin-sdk@0.4.0
  - @be-music/service-web-theme@0.2.0

## 0.6.0

### Minor Changes

- 4860ab3: Offer course playback, recording, Accounts sign-in and Leaderboard submission in the browser player.
  
  - Load LR2/beatoraja courses and difficulty-table courses, create and persist EXPERT/NONSTOP/GRADE courses, edit constraints and connections, and export course files. New user-created courses start unranked.
  - Submit eligible manual single plays and complete course runs to Leaderboard, retain local records, and replay or retry with the recorded mode and random outcomes.
  - Add tempo/pitch controls, persistent hi-speed, automatic render-resolution selection, MP4/WebM recording and silent-mode audio support on compatible mobile browsers.
  - Consolidate the start screen, provide in-place chart search only on the select screen, and organize everyday settings in the Debug Menu.
  - Preserve recordings, browse selection, records and scene flow across retries, drops, reloads and theme changes.
  - Open Accounts for sign-in and account management, and link rankings to the Leaderboard host of the same environment.
  
  The deployment Worker is provided by `@be-music/worker-play`.

### Patch Changes

- Updated dependencies [4860ab3]
  - @be-music/skin-beatoraja@0.3.0
  - @be-music/chart-model@0.5.0
  - @be-music/chart-source@0.3.0
  - @be-music/skin-lr2@0.2.0
  - @be-music/chart-parser@0.3.0
  - @be-music/player-engine@0.9.0
  - @be-music/player-browser@0.10.0
  - @be-music/player-scene-model@0.1.0
  - @be-music/player-skin-sdk@0.3.0
## 0.5.0

### Minor Changes

- The demo now plays on phones and tablets: touch-first devices default the skin effects to Reduced, play with the touch layout (Debug Menu "Play layout": Auto / Desktop / Touch), show pause and quit buttons during play, ask for fullscreen and landscape on a phone's first tap, and block pinch zoom and double-tap fullscreen during play. The Help button and search box no longer sit on top of the play screen.
  
  Be-music skins get more from the demo:
  
  - A Skin settings folder in the Debug Menu, built from the active skin's settings schema; values are stored per skin and apply at once, with a reset button.
  - A skin's decide screen is shown between select and play when the skin defines one.
  - A best record per chart (lamp, EX score, max combo, fewest misses, play count) is kept in localStorage and handed to the select skin.
  
  Play-history auto-save is now off by default.

### Patch Changes

- 71af7d4: Large folder drops reach the song list faster because the demo now hands song-bundle files to the collection loader unopened and only opens theme files before mounting a theme.
- e47c855: Phones held upright no longer get the rotate prompt on screens drawn on the skin's portrait stage (Synesthesia), only where the screen stays landscape (other skins, double play, 24 / 48 KEY). During play the collapsed Debug Menu shrinks to its chevron, so it stays off the skin's header.
- Updated dependencies [74d38d0]
- Updated dependencies [149b7ae]
- Updated dependencies [a444908]
- Updated dependencies [71af7d4]
- Updated dependencies [f32bf8f]
- Updated dependencies [b31951f]
- Updated dependencies [560be1d]
- Updated dependencies [6cdd157]
- Updated dependencies [3f44a11]
- Updated dependencies [485a09f]
- Updated dependencies [b215469]
- Updated dependencies [f6956fe]
- Updated dependencies [75da836]
- Updated dependencies [51ac6fb]
- Updated dependencies [1d88cc7]
  - @be-music/player-browser@0.9.0

## 0.4.0

### Minor Changes

- The demo's Debug Menu gains controls for the new player features, and the page is easier to use full screen.
  
  - A built-in skin picker (Synesthesia by default), a _Skin effects_ level, and an _Add skin_ folder that adds the optional Lattice skin or a skin module from a URL (after a trust prompt); every registered skin's fonts are preloaded so its first frames don't fall back to another face.
  - Volume and compressor sections: master, keysound, and BGM volume, plus live tuning of the key, BGM, master, and legacy compressors.
  - Double-clicking the canvas toggles fullscreen, and the help button sits centred along the bottom edge.

### Patch Changes

- Updated dependencies [de33ab3]
- Updated dependencies [0bc5f3e]
- Updated dependencies [c7b8167]
- Updated dependencies [6c56caa]
- Updated dependencies [31888c0]
- Updated dependencies [b20fc95]
- Updated dependencies [8189111]
- Updated dependencies [b20fc95]
- Updated dependencies [e602330]
- Updated dependencies [465ea3b]
- Updated dependencies [7df86f6]
- Updated dependencies [fe13e85]
- Updated dependencies [e7ff096]
- Updated dependencies [7406456]
  - @be-music/player-browser@0.8.0
  - @be-music/skin-lr2@0.1.6
  - @be-music/skin-beatoraja@0.2.0

## 0.3.2

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies [fcba631]
  - @be-music/skin-lr2@0.1.5
  - @be-music/player-browser@0.7.0

## 0.3.1

### Patch Changes

- Updated dependencies [3bb8a90]
- Updated dependencies [8e240fe]
  - @be-music/player-browser@0.6.2
  - @be-music/skin-lr2@0.1.4
  - @be-music/skin-beatoraja@0.1.2

## 0.3.0

### Minor Changes

- 4f07cfa: Cloudflare Workers hosting and URL-based archive auto-load for the demo.

  - Serve the built SPA from Workers Static Assets and stream the ~31 MB ffmpeg.wasm core (over the 25 MiB per-file asset limit) from an R2 bucket through the Worker.
  - `deploy:cf` runs an md5-gated R2 sync before `wrangler deploy`, re-uploading the wasm core only when `@ffmpeg/core` actually changed (`cf:r2:push` forces an upload); CI keeps using `build:cf` + `wrangler deploy` and never touches R2.
  - Open the page with `?music=https://…/song.zip` and/or `?skin=https://…/theme.zip` to auto-load a chart archive and apply a skin at boot — the archive's charts are listed in the select screen. Cross-origin archive links are fetched through the demo proxy and must use HTTPS.

### Patch Changes

- Updated dependencies [4f07cfa]
  - @be-music/player-browser@0.6.1

## 0.2.7

### Patch Changes

- cd933ce: Update the demo shell for the rearranged default gameplay layout (`index.html` / `styles.css`) and follow the new chrome-injection seam in `main.ts`.
- Updated dependencies [cd933ce]
  - @be-music/player-browser@0.6.0

## 0.2.6

### Patch Changes

- Updated dependencies [63e7f81]
- Updated dependencies [63e7f81]
  - @be-music/player-browser@0.5.1

## 0.2.5

### Patch Changes

- 5b3f2f6: `discoverLr2Themes` scopes its return to `LR2files/Theme/<name>/`, which dropped shared `LR2files/` siblings (`WallPaper/`, `Bgm/`, `Sound/`, …) from the file list handed to the skin loader. The LR2 default select skin references its backdrop via the wildcard `LR2files/WallPaper/Select/*.bmp`; without the siblings the lookup failed and the select scene painted black. Union the theme's own files with all other files under `LR2files/` that aren't part of any other theme subtree, so wildcard `#CUSTOMFILE` assets resolve as before.
- Updated dependencies [0d5083e]
- Updated dependencies [66c8da4]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [09c5448]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [a4f55a9]
- Updated dependencies [636d041]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [5b3f2f6]
- Updated dependencies [8454d1e]
- Updated dependencies [1c2acc4]
  - @be-music/player-browser@0.5.0
  - @be-music/skin-lr2@0.1.3
  - @be-music/skin-beatoraja@0.1.1

## 0.2.4

### Patch Changes

- 6660d40: Help modal now documents beatoraja skin support alongside Lunatic Rave 2. The verified-skin note lists LR2 default, beatoraja default (`skin/default`), `ModernChic`, and `GdbG Original Skin`. "LR2 skin's PLAY / PLAY OPTION" wording is generalized to "the active skin's" since both rendering paths surface those buttons. Mirrored across the English and Japanese help panes.

## 0.2.3

### Patch Changes

- 09f8a2b: Add a beatoraja-theme path alongside LR2 themes: a "Beatoraja preview" folder in the debug menu, a variant dropdown (`7` / `5` / `14` / `10` / `9`), and an "Open preview" button that mounts `BeatorajaPlaySkinPreviewScene`. Texture caches are memoized per entry path, and skin-options panel state persists across mid-edit `replaceSkin` round-trips.

- Updated dependencies [09f8a2b]
  - @be-music/skin-beatoraja@0.1.0
  - @be-music/player-browser@0.4.0
  - @be-music/skin-lr2@0.1.2

## 0.2.2

### Patch Changes

- Updated dependencies [60df93c]
  - @be-music/player-browser@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [a74533c]
  - @be-music/player-browser@0.3.0

## 0.2.0

### Minor Changes

- 2e34f19: Initial Vite-based demo shell that wires `@be-music/player-browser` into a single-page app, with a lil-gui settings panel, a drop overlay, a browser-compatibility check panel, and a Help dialog (usage guide plus the Open-Source attribution list resolved at build time).

- e0ac739: The shared-engine path is the only playback path; the `useSharedEngine` opt-in flag and its Debug Menu checkbox are removed.

### Patch Changes

- Updated dependencies [2e34f19]
- Updated dependencies [e0ac739]
  - @be-music/player-browser@0.2.0
  - @be-music/skin-lr2@0.1.1
