# @be-music/app-play

## 0.22.0

### Minor Changes

- 480bb8d: List Be-Music Registry (formerly Discover the Registry) first on the built-in select screen, and group its releases by title, artist, genre and BPM as Library does, beside level and publication year. Opening one of these views now loads the remaining releases, so its groups are complete. The level view is named By level until you set a range for Your Level.
  
  Add views for finding new charts to Be-Music Registry on the built-in select screen:
  
  - Not played yet lists the charts without a record.
  - Daily picks lists up to 10 charts for each key mode, which change every day and stay within the levels set for Your Level.
  - Most played lists the charts with the most players on the Scoreboard under the selected ruleset.
  - By creator groups the releases by who published them.
  
  Be-Music Registry on the select screen now also groups new releases by the year they were made, beside the year they were published on the Registry. The year comes from when the chart files last changed, so an older work uploaded later is found under its own year.
  
  Searching charts for several words that none holds as typed now finds the ones that hold every word, in any order and in different fields: `roop colorbar` finds the title `colorbar` by the artist `roop`. Help lists an example.
  
  The search also reads the sub-artist (`#SUBARTIST` or `#MAKER`, or bmson's `subartists`), so a chart can be found by who made it.
  
  When the Scoreboard refuses a play because your account is suspended, the status line and the result screen now say so instead of showing `account-suspended`, and say that the play is submitted if the suspension is lifted. The browser keeps it for up to 30 days.
  
  Add the picture that link previews of the player show. The installed player does not download it for offline use.

### Patch Changes

- Updated dependencies: `@be-music/registry-schema@0.4.0`, `@be-music/player-browser@0.27.1`, `@be-music/player-scene-model@0.15.0`, `@be-music/player-ui@0.13.1`, `@be-music/player-skin-sdk@0.21.1`, `@be-music/skin-beatoraja@0.10.2`, `@be-music/skin-lr2@0.9.2`

## 0.21.7

### Patch Changes

- 95387d0: Start with no Bemuse music server. The player used to register Bemuse's official server (`music4.bemuse.ninja`) and ask it for its songs on a first visit, though you had not chosen it. A list already saved in your browser or account stays as it is. Add default server is gone from the options; add a server by its URL.
- Updated dependencies: `@be-music/service-web-theme@0.12.0`

## 0.21.6

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.27.0`, `@be-music/registry-schema@0.3.0`, `@be-music/service-web-theme@0.11.0`

## 0.21.5

### Patch Changes

- 0f4d1ca: Embedded previews separate lanes and align notes with a red judge line, using the center stripe in 9 KEY. Wide previews keep controls clear of the lanes and place chart details beside the BGA for 5, 7 and 9 KEY or below it for other layouts. Keyboard lanes are wider, with a gap between the 48 KEY banks.

  Embedded chart lists and playlists sort each folder by key count, difficulty and level. Catalogs keep release order and show artwork, title and artist in sticky headings. Rows show only titles and artists that differ.

  Switch languages on the first Options tab, including in fullscreen. Skin and library tabs separate shared settings from tab-specific controls, group resets by section and show registered sources in rows or an empty state. A progress bar shows when another page is loading.
- Updated dependencies: `@be-music/player-skin-sdk@0.21.0`, `@be-music/player-ui@0.13.0`, `@be-music/service-web-theme@0.10.0`, `@be-music/player-browser@0.26.3`

## 0.21.4

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.26.2`

## 0.21.3

### Patch Changes

- e526769: Fixed a Registry track reachable only by its link showing as unavailable in Recent and Favorites after a reload. The player looked its release up in the track's catalog, which lists public releases only; it now reads the release's manifest when the catalog leaves it out.

## 0.21.2

### Patch Changes

- 0914b99: The Help dialog keeps service links, copyright and build information available after loading a chart. Links in Help open in a new tab to preserve the current play session. The start screen no longer shows a footer. Help now explains how to play tracks from Registry, lists chart selection shortcuts and groups advanced controls by skin. The Controls tab covers both keyboard and gamepad input.
- f7af953: List every chart of a release opened from the Registry's Play link. Only the chart the link opened on was listed in Recent, so a release outside the library showed one chart and its other charts could not be picked. Recent now lists them all, the opened one first.
- Updated dependencies: `@be-music/service-web-theme@0.9.0`

## 0.21.1

### Patch Changes

- f64262e: Stop a button's tooltip from staying over the page after a tap on a touch screen.
- Updated dependencies: `@be-music/player-browser@0.26.1`, `@be-music/player-skin-sdk@0.20.0`, `@be-music/service-web-theme@0.8.2`, `@be-music/player-ui@0.12.2`

## 0.21.0

### Minor Changes

- 8321a4e: The option strip at the bottom of the select screen no longer steps to gauges and lane options the Options dialog hides, and it now starts with RULESET, which changes the judge ruleset without opening the dialog. The strip and the dialog take their choices from the same rule, so a hidden choice you already picked stays available in both.

### Patch Changes

- 938f977: The start screen and Help say that unavoidable circumstances during the Public Beta may lead us to reset Scoreboard rankings or delete data, instead of saying that data may be deleted without notice.
- Updated dependencies: `@be-music/service-web-theme@0.8.1`, `@be-music/player-browser@0.26.0`, `@be-music/player-engine@0.22.1`, `@be-music/player-skin-sdk@0.19.0`, `@be-music/player-scene-model@0.14.1`, `@be-music/skin-beatoraja@0.10.1`, `@be-music/skin-lr2@0.9.1`, `@be-music/player-ui@0.12.1`

## 0.20.0

### Minor Changes

- f13bc60: The Options dialog shows only the common play and view options, since the full list had grown past 130 and hid the ones most players look for. The gauge, lane, battle and judgment-window lists offer only their common choices too, without plugout. Every option still works: an option or choice changed from its default stays in the dialog.
- 5e89ca4: The embed's video controls have a Playlist button left of the gear when the play was picked from a list of charts or courses. It opens the list over the running play: pick a row to play that chart or course instead, or Back to list to stop the play and return to the list. The panel and the options menu are translucent and blur the play behind them.
  
  The embed's list, and the playlist, show each chart's difficulty, keys, BPM, notes and length, and whether it has long notes, STOPs or mines, beside its title, artist, genre and level.
- 8c783ac: Playing a course replay back ends at the stage where the recorded run ended. The player used to decide by the course gauge whether the run went on, so it could stop at another stage. A course replay without a stored result shows the run judged again.
  
  Replays recorded before this release cannot be opened or sent to the Scoreboard any more: the replay format now holds each fact of a play in one place. A replay slot that cannot be read says why. Files of a NONSTOP course take about half the size.
- 50c9a44: Every version of what Be-Music Play stores in the browser is now 0, and data of another version is skipped instead of converted. **After this update:**
  
  - Replays recorded earlier stay in the lists, where they can be deleted, but no longer play.
  - Best records kept under an option profile, and settings and courses of the earliest releases, are not read.
  - Folders copied for offline play are listed as incomplete. Delete them or copy them again.
  - Settings that hold an earlier spelling of an option go back to its default.
  - Fonts, song lists and loudness measurements are made or fetched again once.
  
  Made courses are not saved over a record that another version wrote.

### Patch Changes

- 5f848a8: Open the Dashboard and Scoreboard profile from the account menu without leaving a play session.
- dd8cf08: Selects on narrow screens now use 16px text, the size the text fields there already had, following Basecoat 1.5.
- 75dab4c: Keep the records of a bmson chart apart from those of a BMS chart that is judged with other windows. Every bmson chart gets a new fingerprint, so its replay slots and its Scoreboard ranking start anew. Local best records stay.
- 16dfaf2: Name the difficulty tables that list a chart on skins that use bmz-player's ids. While a beatoraja theme or an LR2 skin written for beatoraja is in use, the song lists of the player's tables are read in the background, since the select screens of those skins open no table's folder; each list is kept for a day.
  
  Show a chart picked to play without practice as a regular play on its decide screen too: while PRACTICE was on, the screen showed it as a practice play that saves no score.
- d868134: Say on the decide screen of a course replay or a NONSTOP replay whether the recorded play saved its score, by the options it was recorded with. A beatoraja skin showed it by the options selected now.
- 038896c: Start with no difficulty tables, and with Bemuse's official server (`music4.bemuse.ninja`) as the only Bemuse server. The player used to register eight tables and five servers that you had not chosen, and asked all of them for their lists. A list already saved in your browser or account stays as it is. Add default tables is gone from the options; add a table by its URL.
- 16998da: Mark every folded section with the same triangle, turned down while it is open. The details of a failed play link showed no sign that they open, and the settings, the system check, the licenses, the replay history and the local data each drew a different one.
- 5f6ec99: Go on listing Discover the Registry after the Registry changed. Once a release or a Package was published, the next page was refused, and the folder ended there until you pressed Refresh Discover in the options. The list is now read again from its start by itself: the rows and your place among them stay, new releases appear at the top, those withdrawn leave, and the rest follows as you move on.
- f95057c: Open the first select screen with the saved LR2 or beatoraja skin. The screen used to open with the built-in skin and was made again for each remembered folder that held a skin. It now waits for the skin behind the loading overlay, which says so and can be cancelled. Skins of several folders that finish loading together no longer leave the stage empty.
- 1fc6258: End each gauge graph that the result screen steps to on the gauge that play would have ended on. The graph of a play that left notes behind an LR2 negative-BPM reversal stayed at its last judgment although the gauge had dropped to 0, and one that set off a mine after its last note did not show the damage.
- ae0862d: Send a play given up with ESC by the **Submit to Scoreboard** and **Submit when** settings it was started with. When the next play started before the replay of the last one was ready, the last one was sent, or left unsent, by the settings of the next.
- 6049da1: Signing in to an existing account after playing as a guest no longer leaves the guest's waiting plays, favourites and recent plays behind. Waiting plays are sent for the account; favourites, library lists, folder choices and recent plays are added to the account's; the account's options stay, and the guest's are used only when it has none. Only a guest that Accounts has merged into the account is moved, and a guest's copy is removed after the account has it.
- 4726919: Remove the Registry shortcuts, New tracks and Public packages, from the header. Both stay as folders on the select screen.
- 9de6bc1: Keep the settings an older version of the player does not know. A browser that had not reloaded since an update read an account's settings without the options and choices added since, and its next save took them from the account and from the player's other devices. Documents are now stored, merged and sent as they are, and checked only where a page reads them.
- c7b7848: With Be-Music Play open in two tabs, a Registry chart favourited or played in one stays kept when the other keeps one of its own. Each tab wrote the whole list as it had read it when it opened, so the other tab's charts dropped out, and Favorites and Recent could not list them while the Registry was out of reach.
- 1b1f0bf: The player keeps showing who is signed in while the Scoreboard cannot be reached, and the Submit switch stays as the player set it. Signing out shows at once, also when the account cannot be read afterwards.
  
  The theme picked last is the one that stays. A large theme picked or dropped first could finish loading after a small one picked next and replace it, or leave its music on it.
  
  A sort by the Scoreboard's records counts the play just sent. When the play was sent while the folder was being sorted, the order from before it was kept for the folder's next sorts. A list of rivals read earlier no longer replaces one read later either.
- 9d84cc4: Browse the library by title, artist, genre or initial BPM on the built-in selection screen. All tracks still lists every chart in the library.
- ec1c460: An older version of the player, still open in another tab, no longer replaces the settings, best records, dan ranks, play totals or LR2 skin choices that a newer version saved in the same browser. It leaves them as they are and keeps its own changes until the page is closed.
- 1689822: In a NONSTOP course, the end sound of a charge note is heard when the note is let go, and not when nobody holds it. It could also be judged as a note of its own, or take the place of the long note.
- 2e6144e: In a NONSTOP course, LN MODE applies to the stages that name no long-note mode and to no others. With CHARGE NOTE or HELL CHARGE NOTE selected, a course of LN charts could play with charge notes, whose ends count towards the score.
- 4e70af3: Show the result of a NONSTOP run as the result of the play it is. A run that was kept, and one played back, lost the 2P side of an LR2 skin that flips its result, the judgment graphs of a beatoraja skin and the length of the play, which only a practice run showed. The target of a course or a NONSTOP run is settled together with the record from before it and handed to every skin, so an LR2 skin written for beatoraja compares the run with it too.
  
  Pace a NONSTOP run by the best record of its course. The play screen looked for a record of the stitched chart, which has none, so MY BEST stayed empty and a target counted from the best score differed between the play and its result.
- 0ceb3a5: Show every result the same way, whichever skin draws it. A play is now settled (its record, replay slots, replay file and Scoreboard entry) before a skin is picked for its result, and one path makes the result screen for a play, a course stage, a course and a NONSTOP run on every skin family. The symptoms this fixes:
  
  - On a beatoraja skin, the first play of a chart did not play the chart's own first-play result sound.
  - On a beatoraja skin, a NONSTOP result was not compared with the score target, as a course result is.
  - A beatoraja result skin that did not load sent a play straight back to the select screen, and a course on to its next stage. The built-in result shows instead.
  - On a beatoraja skin, the status line under a result did not say why a play set no record.
  - A NONSTOP course replay played back did not show its course's replay slots.
- 66174c5: Settings changed on one device no longer undo the ones changed on another. The player kept the whole newer copy of an account's settings, so choosing HARD on one device and hi-speed 3 on the next lost one of the two. Devices now merge option by option, as tabs already did, and when both changed the same option, the change that reaches the server last stays.
  
  One account's settings no longer reach the next account on the same browser. The hi-speed, tempo, skin, skin settings, compressor tuning and several others also had a copy shared by every account, which the next account started from and saved as its own. Each account now has only its own copy. Without a connection to the account service, the player still starts with this device's volumes, silent mode, renderer, render resolution, skin effects, play layout and CPU workers, and the other settings start from their defaults.
  
  The render resolution saved in an account is now fitted to the display of each device.
- 73828a9: Change two defaults for new players. Judge detail is FAST / SLOW, so the built-in skins show whether a press was early or late. Auto pause on blur is on, so a play no longer runs on while you are in another tab or app. Options you have already saved stay as they are.
- aa976f2: A play link from the Be-Music Registry opens on its chart, or says why it cannot:
  
  - A chart file that could not be downloaded was reported as a release that does not exist, or not at all. The dialog now gives the actual reason, with Try again where it may pass.
  - The page showed nothing while the library was read, and a library that did not answer kept the link from opening. The loading overlay and its Cancel button now show from the start, and the link opens after 10 seconds at most without the library.
  - A chart that only another profile of the release delivers, or that needs no Opus in a release that does, now opens.
  - The cursor could stay off the linked chart or course when the library was listed again meanwhile.
- fc785d7: A replay opened from a file finds its chart by the file's hash, then by title and chart fingerprint, then by title and artist. It no longer goes by the path the replay recorded, which named the folders of whoever played it.
- c342669: Reset settings returns the options to their defaults and nothing else. It also deleted your favourites, difficulty tables, Bemuse servers, catalogs, level edits and picked charts, in this browser and in your account, and its dialog did not say so. A reset made offline now reaches the account with what you changed since.
- 405bf0a: A Scoreboard folder whose list cannot be read says so and is read again, instead of showing as empty. The player left out every chart, rival or summary it could not read, so an answer in a form it did not know looked like no charts at all.
  
  A course run that the Scoreboard keeps without ranking because a stage was played with an assist option now says that. The status line showed the bare code `assist`, in English and in Japanese.
- 8c1547d: A personal best set offline now reaches the Scoreboard once you are online again. A play whose submission failed was dropped, and later plays were not sent either, because they did not beat the best kept in the browser. Plays and course runs that could not be delivered are now kept in the browser and sent when the connection is back, when a play ends or on the next visit, once each and only for the account that made them.
- 0260f34: Keep syncing after the player has been open for ten minutes. A session lasts that long, and only a few requests renewed it: after that, settings, favourites and library choices were no longer saved to the account until the page was opened again, rival targets and rival ghosts were missing, and the select screen lost your place and your rivals on each chart. Every request made for the player now renews a session that has ended and is sent again, and never under another account's session. A page that comes back from the browser's history also renews the session instead of loading again.
- 740018e: Keep syncing the settings of a player with many favourites. Once the document passed 64 KiB, at about 580 favourites, no change to any setting reached the account or the player's other devices again, and nothing said so. A larger document is now sent without `keepalive`, which browsers limit to 64 KiB, and is given the time its size needs. When the server refuses a document for its size, the Options dialog says so.
- 8bce03e: What you change in one tab no longer undoes what you change in another at the same moment. The favourites, the difficulty tables, the Bemuse servers, the external sources, the levels given to charts, the camera settings, the Registry charts kept for you and what you picked for a skin or a chart now all take turns to be stored, as the records do. What still waits for its turn is stored when the page is closed or hidden.
- f2f43e0: A play is no longer held back by a best the Scoreboard never received. With **Submit when** at its default, a play had to beat the best kept in the browser, even one set while signed out, with submissions off or lost to a failed submission, so later plays on that chart stayed missing from the Scoreboard. A play now has to beat the best the Scoreboard is known to have accepted from the player, for the same ruleset and ranking. The first play of each chart after this update is therefore sent once.
- cbcb539: Keep a play that the Scoreboard cannot read yet. A play made while the player and the Scoreboard ran different versions, as during a deployment, was refused and then deleted, although the next version would have taken it. Such a play now stays in the browser for 30 days and is sent again from time to time, without delaying the others. Only a play that no version takes, such as an auto play or one that another account has sent, is removed at once.
- bb75d65: Show the video a chart on a Bemuse server names with `#VIDEOFILE` or `#MOVIE` instead of the server's own background video, as for a BGA in `#BMPxx`.
- 3e1d756: A Registry play link keeps the LR2 or beatoraja skin in use:
  
  - The select screen opened with the built-in skin and changed once the saved skin had loaded. The link now waits for the skin, for 10 seconds at most together with the library.
  - When the browser asked for permission to read the skin's folder again, nothing on the select screen said so. A tab there now reconnects the folder.
  - Reconnecting a folder could ask whether to apply its skin and move the cursor off the linked chart. It now brings back the skin picked before and leaves the cursor where it is.
- ac64a54: Remember the selected skin system, LR2 theme and beatoraja skins for each screen. Reopening saved folders no longer asks whether to apply their skins.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/player-browser@0.25.0`, `@be-music/player-engine@0.22.0`, `@be-music/player-scene-model@0.14.0`, `@be-music/player-skin-sdk@0.18.0`, `@be-music/player-ui@0.12.0`, `@be-music/registry-schema@0.2.0`, `@be-music/service-web-theme@0.8.0`, `@be-music/shared-utils@0.10.0`, `@be-music/skin-beatoraja@0.10.0`, `@be-music/skin-lr2@0.9.0`

## 0.19.0

### Minor Changes

- 5147e17: Play the synthesizer sounds of KaleidBeat `.bmd` charts. The default SoundFont, GeneralUser GS, is downloaded when a chart needs it and kept by the service worker, and the Help's Acknowledgements list shows its licence.
- 2d172c1: The built-in select screen lists the library by category: Library, Favorites, Recent, Challenges, Rivals, Level, Difficulty tables, Courses, Records, Added from and Discover the Registry.
  
  - Discover the Registry lists the Be-Music Registry's public Packages, its newest releases, its event Packages, and the loaded releases by level and by publication year, to try without adding them to the library. A Package's charts are read once its folder is opened. The Packages and the newest releases are listed 50 at a time as the cursor nears the end of those listed (or wraps to it). A library with nothing to play opens on the Packages. Entries already loaded stay as they are until you refresh them in the Catalogs tab of Options.
  - While the cursor is on a Registry chart outside the library, an Add to library panel under the select screen adds that one chart.
  - Challenges has an Almost there folder of the charts whose best record is just short of the next DJ rank or a FULL COMBO, each saying by how much.
  - Favorites are kept across visits and synced with the settings to the account. Edits made in several browsers are merged, and changes that have not synced are reported and retried on reconnect. A Registry chart marked outside the library stays listed after a reload, even when its release can no longer be downloaded, and one marked on another device is looked up on the Registry. A Registry chart keeps its favorites and cursor position when its release's metadata is updated.
  - Added from holds the Packages, the creators, and the folders and servers the charts came from. Local charts can be browsed by their original directory or by top folder, and each folder is indexed only when it is opened.
  - Every fixed course is reviewed before it starts: its stages in order with their key counts, levels and note counts, the estimated duration, the known sizes of remote audio, BGA images and videos, and the reason when a stage cannot be played. The review does not fetch the samples. The Courses list also keeps a random course draw, so you can play the same stages again.
  - A local folder can be saved for offline play in browsers with a directory picker and OPFS. Every file is verified before the copy is opened again, a copy with missing files is marked incomplete and can be deleted, and a failure tells missing files from denied access.
  - A gamepad can confirm a course, and retry or cancel a download.
- e5a70ee: The select screen says which charts are played online, which cannot be played and why. A Registry chart that fails to load is marked with the reason: its release was taken down, deleted or made private, the server could not be reached, or this player does not support it. Starting a chart whose server could not be reached tries it again.
  
  Charts that need the network are marked as unavailable while offline, and their status is checked again on reconnect.
- 97dbc22: Play the `#CONDITIONAL` branches of KaleidBeat charts, with `LAMP` taken from the chart's best record under the selected judge ruleset. The song list, the course confirmation, the choice of play skin and the PRACTICE bar picker read such a chart with its `#DEFAULT` branches.
  
  Keep separate local best records for charts with conditional branches, declared keyboards, STRICTMINE, judged zones or foot pedals. Earlier records stay under their original keys. A Registry chart shows its record before it loads.
  
  Keep course best records separate when a stage uses a revised scoring or lane interpretation. Existing records stay under their original keys, and a course has one record whether or not a run reached its last stages.
- 071bc57: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode, in the Options dialog, its help and the options it is the source of, such as `BATTLE (DX Mode)`. Its rules do not change. Its earlier id is no longer read: settings that name it fall back to their defaults, best records and dan ranks kept under it start again, and replays played under it no longer open.
- 9842f7e: The embed's video controls have an options menu, behind a gear left of the full-screen button: AUTO, the key sounds, the BGM, the invisible notes (off by default) and the hi-speed from 1x to 10x. A change applies to the running play and carries over to the next one.
  
  Turning AUTO on or off hands the lanes over in place, so nothing is loaded again and the sound, the position, the score and the gauge go on. Cleared, the viewer plays the notes from there; checked, AUTO does, and finishes a long note the viewer was holding. A two-player chart is made again in the other mode instead and goes on from the second it had reached, without its intro.
- 28929a5: The embed (`/embed/?release=`) previews a Be-Music Registry release as well as a chart archive: it reads the release's manifest from the Registry, picks the profile the browser supports, checks every file against the manifest, and downloads an asset only when a play needs it. A release ID works as a shortcut for the Registry of the player's environment (`/embed/?release=<release ID>`), and a manifest URL must be HTTPS or on the player's origin. `mode`, `chart`, `course` and `courseName` work as they do for an archive, and `chart` also takes a chart ID. `track` wins when `track` and `release` are both given, and the Load button on a phone shows the release's track title. `/embed/?catalog=<catalog URL>` lists the releases of a Registry catalog together, such as a Package's: up to 100 releases, each read as `release` reads one, their charts in the catalog's order under the catalog's name, and a release that cannot be read left out. `/embed/?package=<Package ID>` is the shortcut for a Package on the player's Registry.
- aa22ff0: Add a Catalogs tab to Options → Library & records for catalogs and release manifests from other sites. A URL is read once to tell what it is and kept in the synced settings, and its releases are listed in the library on every start. A Bemuse server's URL joins the Bemuse servers, and the address of an Artist, Team, Package, Track, Course or difficulty table on the Be-Music Registry opens the dialog that adds it to the library.
  
  - URLs on private hosts, with credentials or with a token in the query are refused. Document requests omit credentials and referrers and reject redirects.
  - **Show only in source folders** keeps the charts of a Bemuse server, external catalog or release manifest out of Library and Level unless another registration includes them. They stay playable from their source.
  - **Check for catalog updates** tells how many subscription and external catalogs have changed without replacing the list, and **Load more levels, years and events** loads the next page of those lists from the Registry.
- 8283ce9: Add Be-Music Registry Artists, Teams, Packages, Tracks and charts to the library. An "Add to Be-Music Play" link (`/library/add?type=…&id=…`) opens a dialog that adds the target or removes it, and the select screen lists the charts of every catalog the account subscribes to, each release once.
  
  - The charts are listed before their files are downloaded, in the Package's order, and the chart you pick is loaded when play starts. A row shows the note count, duration and BPM range its catalog states, then the chart file's own title, artist, genre, level, BPM, notes and length once it is read.
  - Preview audio and banners load without downloading the chart. Ghosts, ranking targets and replay slots work before the chart is read too, by the chart fingerprint its catalog states.
  - The dialog asks before it removes a target and names the subscriptions that keep it in the library, such as a Package that also holds the chart. A target already there through another subscription says so before it is added on its own.
  - A target can be kept in its source folder only, and single charts or a whole track can be hidden from the library and restored. These choices sync across signed-in sessions, and a retry does not overwrite what another device changed.
  - The library is read again on coming back to the page and when the folders are reloaded. Catalogs are read a few at a time and revalidated with ETags, and the last complete one stays listed until a refresh succeeds.
  - The Registry's charts stay in the library when an ended session cannot be renewed.
  - An invalid catalog or subscription target is refused before a request is sent.
  
  The first 32 charts of a large local folder can be played while the rest are being parsed.
  
  A local-only mode in Options → Library & records uses local folders without contacting account or catalog services, and keeps its history and favorites apart from signed-in sessions.
- 4890719: Add **Long Note Override** to the Options dialog: AUTO keeps the chart's long notes, and FORCE LN, FORCE CN and FORCE HCN play every one as that kind, under any judge rules. LN MODE is offered under every ruleset too. When the Scoreboard keeps an old replay out of a ranking because its long notes were judged by older rules, the status line says so.
- 379df85: Play a chart whose first note stands at the very start of measure 0 one measure later, as LR2 does. Until now that note was on the judgment line as the play started. **Note at measure 0** on the Modifiers page of the Options dialog chooses between **Shift one measure (LR2)**, the default, and **Do not shift**. NONSTOP courses apply it to their first stage, and replays play as they were recorded.
- 6464664: Add **Play side (SP)** to the Options dialog (Play → Arrangement): **2P** plays a 5 / 7 KEY chart with the 2P side's keys, and the built-in skins draw its lanes on the 2P side, the scratch on the right.
- 077b370: Fix missing avatars in the Be-Music Play preview by loading Accounts and Scoreboard images from the player's own origin. This lets the browser send the Cloudflare Access cookie.
- 4e7f52f: Recent on the built-in select screen keeps the newest 200 charts played or opened, with the title, artist, key mode and level their rows showed. A chart whose dropped folder is gone or whose release is no longer delivered stays listed as UNAVAILABLE. A chart of a release opened by its link is kept as the Registry chart it came from, so a later visit finds it on the Be-Music Registry again and says LOOKING meanwhile. The newest 200 courses started are kept too, in a folder of their own; cancelling a course at its review does not add it.
  
  Recent also lists recently added charts apart from the play history, by Registry subscription dates, source registrations on this browser and manual imports during the current session. Charts kept in their source folder only, and restored ones without a date, stay out of that list.
  
  Recent and Favorites keep separate lists for each account and the guest.
- 8985545: Add Courses and difficulty tables from the Be-Music Registry. A `/library/add?type=course|table&id=…` link adds a published Course under the Registry's course folders, or a difficulty table with its courses to the tables in Options.
  
  - A Course is kept on the device by its Registry, Course ID and revision. When the Registry publishes a newer revision, the select screen offers it under the cursor, and the saved revision changes only when you take it. The same panel removes the Course from the library.
  - A play link, `?course=<course ID | course URL>`, opens the select screen on the course without adding it to the library or starting it. The course stays in Recent.
  - Stages missing from the library are looked up on the Registry, by MD5 or SHA-256, and loaded when the course starts, both for a Course and for a course of a difficulty table added from the Registry. The loading overlay counts the stages read and has a Cancel button (or press Escape).
  - A course that does not open, or whose stage fails to load, says why in a dialog, with Try again when the failure may pass.
  - The difficulty table settings link to the Registry's course editor when online services are enabled.
- 208fe49: Add a Be-Music Registry folder to the select screens of LR2 and beatoraja skins, grouped by kind: Artist (Artists, Teams and Tracks in the library, and releases opened by their own link), Package (Packages and external catalogs), Difficulty Table (every difficulty table, including those from Options, which used to sit at the root), and Course, Dan and Non Stop (Registry Courses). When several releases deliver the same chart file (the same SHA-256), the folder lists it once, from the newest release.
- 489980d: Add play links for Be-Music Registry releases. `?release=<release ID | manifest URL>` opens the select screen on the release's chart without starting it or adding it to the library. `chart` names a chart by its chart ID, and on the built-in select screen `from` names the Package, creator or difficulty table whose folder opens. A chart already in the library opens on its own row, and any other is listed in Recent. The link leaves the address once read, so a reload does not load it again.
  
  - The player validates the release's manifest, picks the first profile it supports (it decodes a short Ogg Opus sound to learn whether the browser plays the Opus profile), and checks every file's size and SHA-256, and each chart's MD5, before using it. A chart whose chart fingerprint differs from the manifest's is logged.
  - Each bundle of small files is fetched once and its files are cut from it. A chart that needs only a small part of a bundle reads that part with HTTP Range.
  - Opening a release, or starting a Registry chart from a list, shows the loading overlay with a Cancel button (or press Escape), which goes back to the select screen. For a release the overlay also counts the charts read. While a play loads, Now Loading moves with the bytes of the bundles, images and videos as they download.
  - A release or chart that does not load says why in a dialog over the select screen (not found or private, taken down, unreachable, no playable chart, or a manifest or file that is not valid), with Try again when the failure may pass.
  - Files are always asked from the Registry before the player's proxy. A temporary server outage is retried once through another catalog in the library that lists the same issuer, release and chart; a denied or withdrawn release is not.
  - Release, asset and preview URLs are validated before they are requested, and download locations are refreshed when catalogs change. Assets are not downloaded when the manifest denies web playback, and a manifest over 8 MiB or slower than 15 seconds is given up. Chart and media downloads keep their own limits.
  - Charts are matched by their issuer, release and chart IDs, so two editions of a chart are not taken for each other. A play link whose chart ID the release lacks, and manifest or catalog details that conflict when the history is restored, are refused.
- 0d7acf3: A search on the built-in select screen finds charts beyond the library. After the library's results come the matches from registered folders and difficulty tables, the charts you tried and played lately, and what the Be-Music Registry finds for the same text, to try. A chart in the library is listed there alone.
  
  The library's results show at once and the Registry's follow a pause in typing. The next page loads as the cursor nears the end, and earlier matches stay when it fails. A Registry search is given up after 15 seconds, and a Registry that cannot be searched says so in its own part only.
  
  You can hide a chart from new releases, or turn off discovery in this browser, and still search the Registry.
- 01dcb82: A `?replay=<score ID>` link, which a Scoreboard score page opens, offers the replay of that play. The player finds the replay's chart by its file hash or chart fingerprint in the library, then on the Be-Music Registry, and plays the replay from the dialog's Watch button. When the chart is in neither, the dialog names it and comes back once the chart is loaded.
- fc942c4: The built-in select screen shows Scoreboard results and rivals, under the judge ruleset in force.
  
  - Rivals has a folder per rival, in the player's order, of the charts the player is behind on, those close between them, those only the rival cleared and those the rival played lately. Each chart shows the rival's clear lamp and by how many points the player leads or trails. A list is read once its folder is opened, 50 charts at a time, and again after a play is submitted or five minutes later. A chart the library does not hold can be tried from the Be-Music Registry when it delivers it, and the folder's count says how many charts can be played. A chart this device already cleared, or leads on, leaves the list it no longer belongs to. The category shows only for a player signed in with a rival, and signing out forgets it.
  - Challenges has an Overtaken folder for a player signed in with a rival: the charts on which a rival passed them in the last 30 days, the latest first. Each row names the rival and the gap, and starts with NEW when it happened since the folder was last opened. A chart leaves the list once the player ties the rival or takes the lead back.
  - Almost there also lists, for a signed-in player, the charts where a failed play ended within 10 points of gauge of a clear and those where the next place on the Scoreboard is within 1% of the maximum EX score. They follow the charts found from this device's records, and each row says what is missing.
  - Challenges has a Not yet achieved folder, signed in or not: the library's charts nobody has cleared, full-comboed or played, as the Scoreboard tells them, each in a folder of its own. The library is asked about a part at a time as a folder is opened or its end nears.
  - Every folder shows a rival's clear lamp on each row, and on the card the rival's EX score and the difference, the player's place among the players and how many of them cleared the chart. The rival is the one whose folder is open, else the one with the best score. The charts around the cursor are asked for once it rests, and nothing on the screen moves when the answer arrives.
  - A folder can be sorted by the difference from your best rival, your place or the clear rate on the Scoreboard. It is read whole first and then put in order once, and charts without the information come last. Folders of more than 2,000 charts do not offer it.
- 9e8b016: Play against Scoreboard rivals: the score targets RIVAL TOP, RIVAL RANK 2 / 3 and RIVAL NEXT 1 to 3 pace towards a score among the rivals' bests and the player's own, counted as beatoraja's `RivalTargetProperty` counts them, RIVAL 1 to 3 towards the best of the n-th rival in the order the player sets on the Scoreboard, and the RIVAL TOP ghost plays the replay of the best run among the rivals. Both need sign-in and use the ruleset the play is judged by.
  
  The score graph's pacemaker and, beside a second playfield, the 2P plate name a rival ghost by the rival's `@handle`, else their display name.
  
  When a ghost does not show, the console says why: no session, no ranked run, a private replay, a skin without room for it, and so on.
- 451cd24: LR2 and beatoraja skins on the decide, play and result screens now receive the best record, the other charts of the folder, the play options, the target and the player's name, so they no longer show 0 or blanks there, and the select screen shows the player's name. An LR2 result skin written for beatoraja draws its graphs of the notes and judgments. Course stages use the skin LR2 would read for that stage on every screen, and the decide screen of a course replay is marked as one.
  
  A beatoraja select skin in Lua is loaded again on every return to the select screen, as beatoraja does, so the parts its own timers drive stay after a play. What it writes to a file stays too.
  
  The decide screen of a course names the course and its stages, and its result adds up the early and late judgments of every stage.
  
  Pick the options, files and offsets an LR2 skin declares in the skin options, which only listed a beatoraja skin's before, and a beatoraja skin's custom numbers in a new Numbers tab. The picks are kept per skin file.
  
  While you are signed in, LR2 and beatoraja skins show the Scoreboard's ranking and your rival where they would show their own internet ranking. As on the built-in select screen, the summaries of the charts around the cursor are read for it.
  
  The best records now keep the judgments and the score of the best play, how often a chart was cleared and failed, when it was last played and with which options, and the player's totals over every play are kept beside them. Both stay in the browser. Records from before have no judgments until a better EX score is set.
  
  A replay slot can follow LR2's save rules, **Clear (LR2)** and **Full combo (LR2)**, and a skin's own sliders and buttons change the volumes, the lane keys and the save rules.
  
  A theme that only has a beatoraja result skin now shows it after a play on another skin, and a beatoraja theme without a result skin shows the built-in result instead of going straight back to song select.
- 7608e3f: On the built-in select screen a difficulty table lists a folder for each of its levels, then its courses, and each level lists every chart the table names. A chart the library does not hold is looked up on the Be-Music Registry once one of its level's charts is focused: one release lists it to try, several ask the player to pick one when it is decided (kept for later visits, and changed with Pick another release in the Add to library panel), and none leaves a row that cannot be played and lists the table's pages for it. The bars of the table and its levels tell the charts it names from those that can be played.
  
  A release with a different chart hash or distribution is refused, and if the distribution you picked disappears, the player asks before playing an alternative.
  
  A setting in the Catalogs tab of Options shows only the playable charts of difficulty tables for the session and keeps the total count.
  
  A table whose header lists no course but names a song list can be added too.

### Patch Changes

- 4a5b729: End a run of AUTO plays (F10) when Escape leaves the decide screen, and when files dropped or a skin change interrupt it. The run went on with the next chart in place of the select screen.
- 51e9ed7: Use Basecoat's components where the Play page drew its own:
  
  - The embedded preview's loading bar is Basecoat's progress bar instead of a native `<progress>`, with a sweeping bar while the size is unknown that stays still under reduced motion.
  - Help's key labels are Basecoat's `.kbd`, and the history-scope and carried-LN checkboxes are Basecoat checkboxes like their neighbours.
- 2c52c0c: The page's stylesheet takes only the Basecoat components the page uses instead of all of Basecoat, about 97 KB less CSS (24 KB to 15 KB gzipped for the Basecoat part).
- e9c92f9: The course result on a beatoraja skin compares the run with the player's target over the notes of the whole course, as beatoraja does. It had no target, so the target's numbers were hidden, and a Lua skin that works with `main_state.rate_rival()` as it loads gave way to the built-in result.
- dd248cb: A beatoraja theme's result compares the play with your best record from before it: the previous score, max combo, miss count and clear lamp and the differences from them, for a chart, a course stage, a course and a NONSTOP course. It always showed them as on a first play. A run that keeps no record, such as a replay or an AUTO play, is compared with the stored one.
- d2357f8: Keep a Bemuse song's `preview_start`, `readme` and `chart_names`, and each chart's `noteCount`, `bpm`, `duration`, `keys`, `scratch` and `bga`, as the index gives them. They are left out of the song's version, so no kept song is fetched again.
- 85e716c: The Bemuse server field now requires a public HTTPS URL without embedded credentials or secret query parameters. Be-Music Play skips blocked URLs in older lists and applies the same checks to linked files before requesting them directly or through the proxy.
- ed67cf6: Read the Bemuse servers added together at once instead of one after another. They are still listed in the order given, and a server that fails is still reported on its own.
- 5cbe91e: List the files of `#WAVxx`, `#BMPxx`, `#PREVIEW`, `#STAGEFILE`, `#BANNER` and `#BACKBMP` lines that have another character than a space before the name, such as `#BMP01:movie.wmv`, for a song on a Bemuse server.
- 1eeb85b: Show the BGA a Bemuse server song serves as `.mpeg`, `.m1v`, `.m2v`, `.wmv`, `.mov` or `.mkv` under another extension than its chart names. Such a file was not recognized, and Bemuse's own video took the BGA's place.
- 6654f8f: Tell the decide screen the judge ruleset of the play about to start, so a skin that uses bmz-player's ids shows it.
- 62051a5: Refreshing a Bemuse server now applies a 4 MiB size limit and a 15-second timeout to its metadata and sends no credentials. Oversized indexes no longer trigger a proxy retry or enter the cache. Chart and media downloads keep their separate limits.
- e79d477: Built-in skins get the player's language, so Synesthesia shows its select and result screens in Japanese, and switching the language redraws the screen on show.
- fb10b60: The player bundles Orbitron and M PLUS 1p and serves them itself instead of loading them from Google Fonts, so the built-in skin also shows them offline and in local-only mode, and an installed player keeps their files across updates instead of downloading them again.
- 87e64ed: Fix beatoraja course-result skins showing no BPM graph, note counts by kind or TOTAL after an EXPERT or GRADE course. They now read the stage last played, as beatoraja's course result does.
  
  Under the course's name they also show that stage's subtitle, genre, artist, level, BPM and images, where they showed the first stage's with the number of stages reached as the subtitle.
- 14ced1e: Send a course run that went on past a stage given up with ESC, as LR2's courses do, to the Scoreboard, which ranks it as a failed run. It was not sent.
- 73970bf: Fix the level and the table name on the decide screen of beatoraja skins that read them as they load, such as mz-select, which showed `HYPER0` for a level 5 chart. The chart's `#RANDOM` branches are now drawn before the skin loads, so the skin, the screen and the play have the same ones.
- 9bf22e1: The background video of an LR2 skin's decide screen shows from the first play on. It is transcoded while the select screen shows. It had to wait for the select screen's own videos, which held it back until the decide screen had gone.
- a298215: Keep the start card's close button reachable on a landscape phone. The card was taller than the screen, so its top, the close button included, sat under the site header; the card now stays within the stage and scrolls its content, with the close button fixed in its corner. A tap on the card also no longer puts the player into fullscreen, which moved the card before the tap reached its button.
- 9842f7e: Fix the embed cutting off a long sound after the last note. A play now lasts until its last sound has rung out, and the play time and the seek bar count it.
- 5986035: The embed's Beta badge no longer covers the chart list's heading: the heading starts past the badge, which sits in the heading's row.
- 9842f7e: The embed shows that a play is loading instead of an empty stage: a card while a picked chart is fetched or a course is prepared, then a spinner with the loaded share until the samples and the BGA are in.
- 42df1a8: Update fflate to 0.8.4, which fixes hangs and crashes on malformed compressed data.
- 562abba: A new ffmpeg.wasm core reaches players who already have the earlier one. The core was served from a URL without its version and cached for a year, so a browser could keep the old files after an update; the URL now names the version. The deploy workflow uploads the core to R2 when the bucket lacks it.
- 01a4a7a: Be-Music Play opens directly on chart selection instead of the start card. Players can browse new Registry tracks and public Packages or load a local folder or ZIP without dismissing a dialog.
  
  Signed-out players are invited to join the rankings on their first recorded result, without interrupting play.
  
  Signing up, signing in and starting as a guest open the shared Be-Music Accounts page, which returns to Play, instead of dialogs in the player. The handle and name typed in the sign-up dialog used to be lost; Accounts asks for them once the account is made. A guest can sign in to another account there instead of returning as the same guest.
- d4918f3: Go fullscreen on a phone's first tap on the stage. The request was made as the finger went down, before the browser counts the touch as a user gesture, so on a fresh visit it was refused and never made again. It now follows the tap's click, a refused request leaves the next tap to try again, and lane touches during play no longer ask.
- 0055a77: Assign the seven keys, pedal and scratch independently in Options → Keys → FOOTPEDAL. Changing the pedal key leaves double-play bindings intact.
  
  Offer FOOTPEDAL skins in the beatoraja skin picker.
- f7134dc: Show only the avatar in the header: the handle moves to a tooltip on it, and an account without an avatar gets a user icon. The avatar opens a menu with My page on the Scoreboard and Account settings, both in another tab, and Sign out, which signs out without leaving the player. It used to open the Scoreboard page directly.
- 234a0d7: Switching profiles could load another player's Bemuse servers and difficulty tables. Be-Music Play now saves each profile's sources, external catalogs included, separately and restores them from that profile's existing settings.
  
  Difficulty tables restored from an older client now appear even if this device previously marked them as removed.
- 89ed8d3: Play a KaleidBeat chart's own decide, play-stop and result sounds, including its first-play result sound on a recorded play of a chart with no record before it.
- bd497ca: Give a pressed key to one row of the key config. A row left waiting on one page took the key as well when a row on another page was clicked next.
- 234636a: The key filter in Options offers every supported bmson key count, 24 and 48 keys included. Saved settings and selection positions keep it across visits.
- 92c9dbb: Show what the player asked for last, however slowly an earlier choice loads. A chart, a course, a replay or a skin that finished loading late could take the screen from a chart started since, lock the options of a play that never showed, or replace its status line.
  
  Keep the skin family and the skin options picked last. When two were picked in quick succession, the one whose files took longer to load replaced the later pick.
  
  Keep a chart that was just picked when the select screen lists new courses in the background, instead of going back to the select screen.
- 3f921e9: A large library takes less memory and browser storage, and its charts are read faster the first time: each chart kept its list of sound files three times.
- 758122c: Show the footer's build time in the viewer's time zone instead of UTC.
- 84efc59: - The start card's Submit checkbox is remembered on the next visit, as the same setting in the Options dialog is.
  - The select screen comes back after "Open files" or the folder picker is given files with nothing to import. It used to leave the stage empty.
- 4e93159: A file of an LR2 theme that cannot be read is named in a console warning.
- f462e39: An LR2 GRADE course now starts with the BATTLE mode, EXTRA MODE, GAMBOL, ADD NOTES, LOUDNESS and the LR2 note effects turned off, as LR2 does. A stage used to play with them, so a course could be played on a chart D-BATTLE or ADD NOTES had changed. The player's own settings come back after the course.
- b9c0e9d: Fixes to NONSTOP courses:
  
  - The connections shown for a RANDOM MIX of more than six stages are the ones it is played with, and changing one no longer turns others into FADE. A saved mix is corrected when it is read.
  - A NONSTOP course that cannot be stitched because of an error says so. Nothing happened before.
- 1cf55b8: - With the player open in two tabs, a play in one no longer erases the best records, dan ranks and play totals the other kept since it opened. The tabs add to the same ones, also when both save at the same moment, and each shows the other's.
  - A course made, edited or deleted in one tab stays so when another tab saves its courses, and the list of kept Bemuse song files covers every tab, so they stay within their share of the disk.
  - A Bemuse server or difficulty table added or removed in one tab stays so when the list is edited in another, and so does a Be-Music Skin's setting. Each tab used to store its own copy over the others'. The lists open in the Options dialog follow the other tabs.
  - An option changed in one tab, a compressor's tuning included, stays so when another option is changed in another tab, and a change made after a reset in the other tab no longer brings the old settings back.
  - **Reset settings and reload** keeps the dan ranks, as it keeps the best records and the play totals.
- a01d509: Fix two places where the Options dialog told a play wrongly:
  
  - The record line for SP TO DP corrected left out its LIGHT ASSIST. It now reads as for SP TO DP, which is how the play is recorded.
  - PRACTICE under plugout offered a JUDGERANK that changed nothing. It is now hidden there.
- 2792340: Fix the Options dialog showing, and saving, other options than the plays use. "Reuse previous arrangement", FLOATING HI-SPEED turning HS-FIX off, and FLOATING HI-SPEED switched during a play did not reach the dialog, so the old values were back after a reload. Every change of a play option now reaches the dialog from one place.
- 43e350a: After an update, a tab still running the previous version no longer writes its parsed charts into the new version's cache, which then listed and played those charts as the old version read them. It no longer reads the new version's either.
- 1283c85: The play screen's 1P plate names a signed-in player by their handle as `@handle` instead of their display name (which, left blank, showed nothing).
- 26058e9: The PRACTICE bar picker no longer cuts the lowest bars off the score in a low window, nor puts its buttons out of reach on a phone. The dialog now scrolls under its buttons, which stay at the bottom, and the score keeps its whole height.
- d511519: Editing library sources in two browsers could restore removed URLs or discard new ones, and removing a source while its addition was still syncing could leave it registered after a connection failure. Be-Music Play now merges edits to external catalogs, manifests, Bemuse servers and difficulty tables by URL, and retries offline changes, removals included, on reconnect.
  
  The library source settings show when changes are waiting to sync with your account. The notice clears after a successful retry.
- b9f4784: Find the files of a packaged Bemuse song through an index instead of searching the whole list for each one.
- 18b3855: Keep the language picked in the header or Help for the next visit; a reload used to go back to the browser's language. `?lang=` in the address picks a language too, and the silent mode texts follow the language shown. The start card's "Play in silent mode" label no longer repeats itself in Safari.
- 220b718: A LIFT changed during play is kept for the next play, as the hi-speed is.
- d7ac731: Fix a difficulty table that came back until the next reload when it was removed while it was being read.
- 882127e: An offline settings reset could remain unsynced after a reload. Be-Music Play now retries the reset on reconnect, preserves subsequent edits, and discards queued saves superseded by another tab's reset.
- 29730ca: **Reuse previous arrangement** works under every ruleset: under any but beatoraja's the button said the arrangement was selected, but the next play drew a new one.
  
  A reused arrangement is dropped when LN MODE or **Note at measure 0** changes, and restores both: the next play kept the recorded ones while the Options dialog showed the new choice.
- cd410a7: Keep up to 128 recent folder and category positions on this device for each account and the guest, with the sort chosen for each key filter and folder. Positions are not read or written while the account cannot be verified.
- b162148: Fix a play sent from a player left open for more than ten minutes failing with "sign in first": the player's session had ended, so before sending a play or a course run it now renews the session in a hidden frame while Accounts is still signed in, and sends again once if the session ended between the check and the send.
- 45aca1a: Fix the player staying signed out after a sign-in on another Be-Music host when its page came from the service worker's cache or the back-forward cache, which skip the Worker's silent sign-in: on start and on a restored page, the player asks whether a silent sign-in would succeed and runs it.
- f8cb685: Show Japanese help for difficulty tables and recording settings. Explain how gauge rules, replay settings and key assignments work.
- f4f9d2d: Long library source names now wrap beside the Remove button in narrow settings panels, keeping the action visible alongside its source.
- d7ac731: Keep a play going when a Bemuse server is added while it runs. Adding one threw the play, its decide screen or its result away for the select screen; the server is now read once the select screen is back, as the other sources are.
- 1747b5d: Switch services from the Play header.
- 890684c: Point every tooltip at its button: only the header's tooltips had a point. Play now takes the services' shared tooltip styles and draws the point in its black bubble's colours and border.
- 4b0c7bd: Give the Quit button of a paused play on a phone a solid background. On an upright phone the header's "PLAY" showed through it. It also lines up with the Pause button.
- 3fe3f3f: Fix an automatic recording ending on a bright result screen instead of black when the result screen renders slowly: it now waits for the recorder's fully faded frame before holding black and saving.
- Updated dependencies: `@be-music/player-browser@0.24.0`, `@be-music/skin-beatoraja@0.9.0`, `@be-music/player-skin-sdk@0.17.0`, `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/skin-lr2@0.8.0`, `@be-music/player-scene-model@0.13.0`, `@be-music/player-engine@0.21.0`, `@be-music/player-ui@0.11.0`, `@be-music/registry-schema@0.1.0`, `@be-music/service-web-theme@0.7.0`, `@be-music/shared-utils@0.9.0`

## 0.18.0

### Minor Changes

- 64bae41: The player links the Scoreboard and the Dashboard its Worker configures, read from a `be-music-service-origins` meta element (`@be-music/app-play/service-origins`), and derives them from its host only when the page has none, such as on a local dev server.
- 1b11ba2: Add **Options → Audio → Compressor → Engine**. **Low latency** (the default) removes the 12 ms the browser's compressors added to every keysound and BGM sample; **Browser (look-ahead)** keeps the browser's own compressors.
- 34fd78c: Options → Audio gains Output buffer (next play). Standard (default) keeps the browser's interactive buffer; Small asks for the smallest one, which shortens the output latency by a few milliseconds where the browser offers it (5–7 ms in Chrome on a Mac) but may drop out at a busy moment such as loading.
- 1fea679: Options → Audio gains Latency compensation (next play). Off (default) keeps the notes and judgment on the audio clock, as LR2 and beatoraja do, so keysounds stay in time with the BGM; Auto moves the notes and judgment to the sound you hear by the measured output latency, which helps over Bluetooth. Below it, Output latency (now) shows the current device's latency while the dialog is open, and Output latency (last play) shows what the last play measured and whether it compensated it.

### Patch Changes

- 298e827: Name the Options dialog's mine modifier `Mines (beatoraja)` again, with plain `REMOVE` / `ADD RANDOM` / `ADD NEAR` / `ADD ALL` choices: the row showed as `Mines` with a `(beatoraja)` suffix on every choice, so its Help entry and Japanese label did not match it.
- a22150a: The player calls the Leaderboard the Scoreboard: the Options folder, the "Submit to Scoreboard" setting, the result messages and the ghost source read Scoreboard. Settings saved under the former names (`submitToLeaderboard`, `leaderboardSubmitRule`, the `LEADERBOARD_TOP` ghost) carry over.
- 9b229ff: In a short window, the RANDOM MIX conditions dialog ran past the bottom of the screen, so its OK and Cancel buttons could not be reached. The player's dialogs now scroll when their content is taller than the window.
- Updated dependencies: `@be-music/player-browser@0.23.0`, `@be-music/player-skin-sdk@0.16.0`, `@be-music/service-web-theme@0.6.0`, `@be-music/player-engine@0.20.0`, `@be-music/player-ui@0.10.3`, `@be-music/player-scene-model@0.12.1`, `@be-music/skin-beatoraja@0.8.4`, `@be-music/skin-lr2@0.7.8`

## 0.17.0

### Minor Changes

- 9ae1a35: Add **Options → Audio → Loudness normalization (next play)**, off by default, to even out loudness between charts. A chart that has not been measured yet is analyzed as it loads, and the result is kept in IndexedDB (`be-music-loudness`), so each chart is analyzed only once. The analysis runs behind NOW LOADING, whose progress includes it. **Loudness offset (dB)**, shown while normalization is on, moves the target from −12 to +12 dB, since most charts are louder than −18 LUFS and normalization usually turns them down.
- dcb6d37: Remove **Options → Audio → Peak gain (next play)** in favour of **Loudness normalization (next play)**. A saved peak gain choice is ignored, so plays that had it on play at the chart's own level until normalization is turned on.

### Patch Changes

- 9b90db6: Add **Judge target difference (built-in skins)** to the Options dialog's View folder: it shows the EX score's lead on or lag behind the score target above the judgment, and is switched on and off apart from the judge detail's FAST / SLOW.
- 5ab0376: On the select screen, moving between charts of one track that share a `#PREVIEW` and a `#BANNER` keeps the preview playing and the banner shown, instead of restarting the preview and flickering the banner. Charts without a `#PREVIEW` keep their preview playing too when they sound the same, and `#STAGEFILE` / `#BACKBMP` stay shown like the banner.
- bcebc1b: Make a PRACTICE bar sound as soon as it is pressed: the bar picker decodes the chart's samples while it is open, and Start practice reuses them instead of decoding them again.
- Updated dependencies: `@be-music/player-browser@0.22.0`, `@be-music/player-scene-model@0.12.0`, `@be-music/player-skin-sdk@0.15.0`, `@be-music/skin-beatoraja@0.8.3`, `@be-music/skin-lr2@0.7.7`, `@be-music/player-ui@0.10.2`

## 0.16.0

### Minor Changes

- 7a086c3: Add Transcode quality (Low, Standard, High, Very high) to Options → Advanced → BGA video transcode, the same steps as Capture's Video quality, saved with the other settings.
- 4e29aae: The Camera tab previews the camera as soon as Show camera in BGA is on, with no Preview button, and adds Camera resolution (the camera's own, 480p, 720p, 1080p) and Camera aspect ratio (the camera's own, 4:3, 16:9, 1:1), asked of the camera as ideals.
- 4dc657d: Picking LR2's or beatoraja's built-in skin controls now overwrites the key config: every screen operation that key map has goes back to its keys there, dropping the keys you changed (it asks first), instead of a mode that kept them. Keys for operations only the other key map has stay.
- 4cea6ab: Replace the BPM GUIDE switch in Options → View → Effects with four switches that choose the labels over the lanes: Guide: BPM (beatoraja's BPM GUIDE, read as a play starts, with its light-assist rule), and Guide: STOP, Guide: SCROLL and Guide: SPEED (viewing preferences, live during a play, which change no record or replay). All are off by default; a player who had BPM GUIDE on keeps the STOP labels.
- 4f3f513: Options → Scoreboard shows the account as a sign-in form: signed out, sign in with a passkey, Google or Discord, or sign up; a guest account shows its name, Keep this account and the same sign-in methods; a kept account shows its avatar, name and handle with links to its page and to sign out. The submission settings follow below.
- 1933b54: Options → Library → Library & records splits where charts come from into tabs: Local folders (the remembered folders and Reload folders), Bemuse servers (the servers and Bemuse ReplayGain) and Difficulty tables (moved from the Course section).
- 7efc999: Tidy the Options dialog: Capture is a tab of its own; the Library tab drops the status line, Open folder and Open files (Add folder registers folders, and the start card still opens files) and Clear best records; Auto-save replays is now Auto-download replays; Skip stage results reads ステージのリザルトをスキップ in Japanese; the Keys tab opens on the screens' keys, then 5 / 7 / 10 / 14 KEY and 9 KEY; and Auto-detect resolution is now Use the best resolution (最適な解像度に変更する).
- 6403206: The PRACTICE bar picker's Tempo group gains a **Change the tempo** switch, the Options dialog's Tempo → Enabled: while it is off the bars sound and the play runs at the chart's own tempo and the tempo fields are disabled, keeping the percent set. Entering a tempo no longer turns the tempo on or off by itself.
- 457f538: Add Video quality (Low, Standard, High, Very high) under Options → Capture, saved with the other settings. It sets the bitrate of a gameplay recording; Video format and Video quality apply when a recording starts and are disabled while one runs.
- 4787e65: Remove the Judged notes option (hide a note the moment it is judged). A judged note always stays until its time, as in LR2 and beatoraja; a value a browser saved is ignored and drops out with the next save.
- f314b43: The select screen opens where you left it on the next visit: the open folders, the cursor and the bar under it. The search, the favourites and the list options start fresh.

### Patch Changes

- d86120a: Show chart warnings, replay slots, the course being made and beatoraja Skin Config as tabs in one dock along the stage's bottom edge. Panels appearing together no longer stack, shift or cover the skin's buttons: they keep a fixed order, show only on their own screens, and open one at a time above the row.
- 0d705d5: Keep the initial Drop card visible until the player closes it or drops a folder containing a chart or skin.
- da10af5: Redesign the installed app icon with a rounded, lit rim and a larger playfield whose lanes fade into the background. The lanes and notes remain readable at Dock and Spotlight sizes.
- 7cb9305: Declare Options dialog defaults in the JSON layout and reset settings one section at a time.
- 420aaa1: Open the practice range picker from chart select without changing the saved play mode. Keep the replay history dock clear of Synesthesia’s landscape footer shortcuts. Keep fullscreen unchanged when a select control is clicked twice in quick succession.
- 57eb68f: Turn on Record every play to download each gameplay video automatically. Set how long to hold the result after its entrance, including the fade to black. The default is three seconds. Native uses Synesthesia for the recorded screens.
- ed00c66: Return to chart select with an error when gameplay preparation fails so the selected chart can be retried.
- 1b7b155: Add a saved Show FPS option so the frame-rate readout can stay visible during gameplay. The FPS shortcut changes the same setting.
- 93be62b: List registered Bemuse servers as soon as the select screen opens so that server rows stay in place as their charts load.
- 483c2b2: Play layout Auto keeps the desktop layout on tablets and picks the touch layout on phones only. A tablet's lanes previously stretched across the stage in the touch layout; they now keep the desktop widths and still take touches.
- Updated dependencies: `@be-music/player-browser@0.21.0`, `@be-music/player-skin-sdk@0.14.0`, `@be-music/player-ui@0.10.1`, `@be-music/chart-source@0.9.1`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/player-scene-model@0.11.0`, `@be-music/chart-model@0.13.0`, `@be-music/chart-parser@0.8.1`, `@be-music/skin-lr2@0.7.6`, `@be-music/skin-beatoraja@0.8.2`

## 0.15.0

### Minor Changes

- 90824c3: Register Bemuse music servers in the Library & records section of Options, starting with the public servers (Bemuse's official server, flicknote, METTATUNES, The Forgetalia and yuinore.net). Each registered server's songs are listed as a library folder every time the player opens, and the list follows the Options settings to the player's other browsers.
  
  Songs play as Bemuse serves them: packed sounds are read out of their `.bemuse` packages when a song is played, unpacked songs and the images and videos beside a package are read from the song folder, and the song's preview, background video (at `video_offset`), loading and back images and ReplayGain apply to its charts.
  
  Chart files are kept between visits and checked against the server index, and a server that does not allow other sites to read it is read through the player's proxy (remembered, so it is tried directly only once). A damaged saved server list falls back to the public servers.
- 2d3ad94: Help's Keyboard tab lists which gamepad and IIDX controller button is which key, turntable direction, START and SELECT, for the play and for the select, decide and result screens, which now take a gamepad.
- 6587aa7: The Options dialog's Gauge and Gauge 2P now list the other sources' gauges after the judge ruleset's own, named with their source (HARD (LR2), EX-HARD (beatoraja), ASSISTED EASY (DX Mode)). Such a pick is saved and restored, stays selected across a change of judge ruleset, and plays on its source's gauge whichever ruleset judges.
- e047118: NONSTOP courses of LRX charts play as one stitched LRX chart, and a course that mixes LRX with other formats, or LRX lane types, says so.
- df75926: List Toy Musical 3's chart lists (`.n2x`) in a dropped folder as EXPERT courses, one per list, playing every listed chart in order whatever its unlock conditions. A list naming a chart the drop does not hold lists the course but cannot start it.
- 7f701ca: The View tab's Effects page of the Options dialog sets BGA (OFF, ON, AUTOPLAY ONLY), BGA size and Score graph for every skin. Only an LR2 select skin's buttons could change them before, and they are now kept with the other options.
- 4f52262: The Options dialog offers the `plugout` judge ruleset and its gauges under plugout's own names (NORMAL, HAZARD, EXNORMAL, EXHARD, EXHAZARD, EX EASY), also as another source's gauges under every other ruleset. Plays judged under plugout keep their best records and dan ranks, and its lowest auto-shift gauge reads EASY / NORMAL.
- 466992b: PRACTICE's GAUGE TYPE, in the Options dialog and the bar picker, now lists the other sources' gauges after the judge ruleset's own, named with their source (`ASSIST EASY (beatoraja)`), so beatoraja's ASSIST EASY can be practised under LR2 rules. GAUGE CATEGORY shows for a beatoraja gauge under every ruleset.
- 8be44a8: The PRACTICE bar picker groups its settings into Tempo, Range and Gauge and judge, sets the tempo from a **Target BPM** (the BPM the bars picked start at, at the play tempo), and offers **Keep LNs held into the bars** (on by default), also on the Options dialog's Practice page. With **Keep pitch**, the picker stretches each bar's sounds in the background while it is open and starts over when the tempo or pitch changes, so bars sound without the wait and the page no longer stalls.
- 63d8264: The PRACTICE bar picker shows the tempo's **Pitch** setting, reads the score's BPMs at the tempo set, and sounds each bar at that tempo and pitch. Shift-press or a drag now sounds each bar the run takes in at once, instead of the whole run after it settles.
- 7beff90: The PRACTICE bar picker now sets the play tempo and how many bars of rest a practice play gives before and after the bars picked (REST BEFORE and REST AFTER, 0 to 8, 1 by default; also on the Options dialog's Practice page).
- 7218c1d: Remember the folders the player opens or drops, on browsers that can keep folder access, and load them again on the next visit. Options → Library & records lists them under Folders to load, where a folder is added, changed or removed for the next visit, and opening or dropping another folder adds it to the list. A folder whose access the browser asks for again shows a Reconnect button; a saved folder the browser no longer answers for is taken off the list with a note saying so, and the rest of the library loads as usual. A folder dropped where access cannot be kept is listed for the current visit, and a folder drop opens the Library root with the new folder selected.
- 73e1d75: Keep what the player reads from difficulty tables and Bemuse music servers in this browser, so opening the player again asks those sites for nothing for a day and a site that is down stays listed from its last copy.
  
  - Difficulty-table pages, headers and song lists, and Bemuse server indexes, are kept for a day; a song's Bemuse asset index, charts and preview check are kept until the server's index lists the song differently.
  - Bemuse sound chunks are kept on disk (up to 1 GiB, oldest use first out), so a song played again downloads nothing.
  - Files asked for again go as revalidations, so a server that sends validators answers an unchanged file with a 304.
  - Reload folders (F8 / F2 on the select screen, and a new button in Options → Library & records) asks the tables and servers again at once.
- c06e0c4: Add "Record device names in replays" to the Options dialog's Library & records folder. Off by default; when on, a replay also keeps each controller's name as the browser reports it (often with its vendor and product ids), in saved files, replay slots and Scoreboard submissions. The setting is saved, and locked while a play runs.
- a2f00a1: Keep completed manual replays in local history and let replay slots select entries by their configured rules. Browse, download, and replay chart and course history from the select screen.
- 5f998f2: The Options dialog offers **WINDOW HOLD (beatoraja)** on the View tab, beside HS-FIX: a play takes START as held until its last note, as beatoraja's option does. It is saved and locked during a play.

### Patch Changes

- b261448: Add a "Bemuse ReplayGain" option to the Library & records folder: on by default, it plays Bemuse server songs at the volume their server sets, as before; off plays their charts at their own `#VOLWAV`. Switching it applies to the songs already listed.
- 4dc4b33: Skip the dropped skin confirmation with “Do not ask again”, which remembers whether the skin was accepted or canceled: canceling keeps the current skin on later folder loads while their charts still load. Turn the confirmation back on in the Skin options.
- 20647d7: ESC on a course stage played on LR2's course gauges goes on to the next stage while the gauge holds, as LR2 does, instead of ending the course; the other gauges still show the course result. Once the stage judged a GOOD or better, its result shows as FAILED before the next stage or the course result, as in LR2 (Skip stage results still skips it), and the stage is recorded as given up with no stage record. A course replay plays on past a stage its run gave up and went on after, showing its result where the recorded run did.
- 0e047c7: Add a Difficulty tables list to Options → Course in place of the Table URL field: it shows every remembered table by name, adds one by URL, removes one (taking its courses off the select screen at once), and adds back the well-known tables removed from it. The removed well-known tables are stored and synced with the settings, so removing the last table leaves the list empty instead of returning to the defaults.
- ff82533: Fix the well-known difficulty tables not showing for players who had used the player before: earlier builds stored an empty table list with every Options save (and synced it to the account), which read as a list of no tables. A stored empty list now reads as none, so it gets the well-known tables.
- 7c6db27: Default to BMS LNTYPE 1 when the chart omits the header, matching reference playback.
- 2b8c5cd: Press dialog buttons from the keyboard, with each button showing its keys: Cmd+Enter (Ctrl+Enter off a Mac) for the primary button, Escape for Cancel or Close, and the initial of the English label for the other buttons (the same key in every language).
- 6c509c3: Difficulty tables now import from sites that send no CORS headers: the course import fetches a table on another origin through the player's same-origin proxy, as `?music=` archives are; the proxy names itself with a User-Agent, so hosts that refuse requests without one also load. Until a list is stored, the player also imports well-known tables whose headers list courses (NEW GENERATION normal and insane, Satellite, Stella, DP Satellite, Stardust, Starlight and Luminous); a table imported by URL is stored after them.
- c834489: Add per-side Include scratch (LR2) switches to the Play options dialog and persist each selection.
- 074fdce: Show the Japanese text of the LRX chart warnings (an unsupported lane type or channel).
- 263eb5b: Fix the MY COURSES, MY NONSTOP and MY DAN folders disappearing from the select screen when no course file or difficulty table was loaded: charts loaded from Bemuse music servers, a dropped ZIP archive or a `?music=` URL replaced the library without listing the player's own course folders again. Every chart load now lists them again.
- 5434f96: Deciding a course with stages missing from the collection now opens a dialog listing those stages. For a course imported from a difficulty table, it looks each stage up in the table's song list (`data_url`, fetched through the proxy when first needed) and links to the song's, chart's and pack's download pages, which open in a new tab. Focusing such a course also fetches the list once and names the missing stages of the table's courses by their songs instead of `course N`.
- 1476911: Submit course plays of Nanasi Groove 2 `.n2s` stages with the `.pms` lane-mode input, so the Scoreboard recomputes the same fingerprint the player recorded.
- bad3cc8: On a course bar, the Options dialog's nanasigroove NOTES now shows COPY and DBLCOPY dimmed and not selectable, since a course stage keeps its key mode and leaves COPY out; DOUBLE stays offered. A pick made on a chart bar is kept for the charts.
- f76ec33: The Options dialog's Record row now says that the player's nanasigroove NOTES COPY or DBLCOPY keeps no record on a chart it copies.
- 15977f2: The help beside a list in the Options dialog now lists what each of its choices does, in English and Japanese, and marks the one picked. A click on the **?** keeps the help open so a long list can be scrolled.
- 7107151: The Options dialog is easier to find things in. A search field beside its title lists the options whose name, place, choices or help match, and opens the one picked. The tab showing is now filled so it stands out, the pages of a tab stay in reach while its rows scroll, the dialog is larger on a desktop, and a slider sits on one line with its label and number.
- 123b647: Start-up with a remembered folder no longer walks the folder or reads its chart files before the select screen shows: the folder's file listing and each chart's parse key are kept from the last load, the charts come from the parsed-chart cache in batches, and the folder is walked afterwards in a worker to pick up what changed on disk. A library of 4,500 charts (150,000 files) that took about 4 seconds to list now takes under 1. Course stages and best records take each chart's file hashes from the load, so a library with courses or difficulty tables is no longer read again in full after every start.
  
  The first select screen lists the saved folders, the Bemuse music servers and the difficulty tables kept from the last visit together, then refreshes every source in the background and keeps the selected chart. Refreshes pause during a play and resume on the select screen.
- ea95d05: Use スクラッチ throughout the Japanese key guide, key settings, and Help.
- 63c0613: Going back to the select screen no longer drops the decoded samples of the last play: they stay while the cursor is on a chart of the same track, so playing another difficulty of it skips decoding the samples it shares.
- 6fa71da: Give the favicon, install icons, and web app manifest new URLs when their contents change so browsers can pick up updated artwork. Precache the versioned URLs for offline use.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/player-browser@0.20.0`, `@be-music/skin-beatoraja@0.8.1`, `@be-music/chart-parser@0.8.0`, `@be-music/chart-model@0.12.0`, `@be-music/chart-source@0.9.0`, `@be-music/player-ui@0.10.0`, `@be-music/player-skin-sdk@0.13.0`, `@be-music/player-scene-model@0.10.0`, `@be-music/skin-lr2@0.7.5`, `@be-music/shared-utils@0.8.0`

## 0.14.0

### Minor Changes

- 5f343fc: Add the LR2 mania options, AC and beatoraja display options, score targets, GUIDE SE and a renderer choice, and fix NONSTOP and RANDOM MIX starts.
  
  - Add **Lane brightness (AC)** and **Judgment display (AC)** to Options → View → Effects.
  - List the new **BATTLE (DX Mode)**, **M-RAN 1P** and **M-RAN 2P** select keys in the Keys tab and its help.
  - Add **Auto scratch notes (AC)** to Options → View: Show or Hide the scratch notes AUTO SCRATCH plays. It applies live and is saved with the other settings.
  - Add **Show judge area (beatoraja)** and **Mark processed notes (beatoraja)** to Options → View → Effects. Both apply live and are saved with the other settings.
  - Add **GUIDE SE (beatoraja)** to the Options dialog's Play → Assist page: a beatoraja sound set's sound plays at each judgment.
  - Add **Judge detail**, **Judge detail: keys and scratch apart** and **Judgment counts** for the built-in skins to the Options dialog's View → Effects page.
  - Add **Judgment position (built-in skins, %)** to the Options dialog's View → Effects page: the built-in skins' judgment and combo move up or down the lanes, live during a play.
  - Offer 0.5× and 0.75× render resolutions for GPUs that cannot keep up even on a 1× display, and run the first-run resolution benchmark on 1× displays too, so a low-spec machine settles on a resolution that holds the frame rate instead of dropping frames at 1×.
  - Add **GAMBOL (LR2)** to Options → Play options, shown with LR2 rules: OFF, LEVEL 1 or LEVEL 2. It is locked during play and saved with the other settings.
  - Under LR2 rules the Gauge list offers DEATH corrected, LR2's HAZARD clearing by survival, while DEATH now needs HP 80 at the end of a single chart as in LR2. DEATH corrected is also among the LR2 PRACTICE gauge choices.
  - Add **ADD NOTES (LR2)**, **LOUDNESS (LR2)**, **ADD LONGNOTES (LR2)** and **ADD MINES (LR2)** to Options → Play options. They are locked during play and saved with the other settings.
  - Add an **LR2 mania options** section to Options → View → Effects with ACCELERATION, EARTHQUAKE, TORNADO, SUPERLOOP, CHAR, HEARTBEAT, NABEATSU, SINCURVE, WAVE, SPIRAL effect, SIDEJUMP. The options apply live and are saved with the other settings.
  - The Options dialog offers S-RANDOM 9KEY corrected (LR2) and CONVERGE corrected (LR2), the corrected forms of LR2's S-RANDOM and CONVERGE, while S-RANDOM (LR2 / DX Mode) and CONVERGE (LR2) now reproduce LR2's nine-key draw onto the 2P scratch and CONVERGE's 2P target one lane to the right.
  - Add **SOFTLANDING LEVEL 1 (LR2)** and **SOFTLANDING LEVEL 2 (LR2)** to the scroll selector. The selector is now labelled **Scroll**, and its beatoraja choices read **REMOVE (beatoraja)** and **ADD (beatoraja)**.
  - Open the Options dialog on its LR2 mania options section with F2 on the select screen under the LR2 key map, the key LR2 shows its mania panel with.
  - The Options dialog lists RANDOM once instead of once per source, since LR2, beatoraja and DX Mode shuffle the keys alike, and lists S-RANDOM as S-RANDOM (LR2 / DX Mode) and S-RANDOM (beatoraja). Saved settings holding a per-source RANDOM or DX Mode's S-RANDOM keep working.
  - Show the song being played in a NONSTOP play with the built-in skins: the title, artist and genre now follow each stage, crossfading as the next stage begins, instead of showing the course's title throughout.
  - Keep parsed charts in this browser (IndexedDB `be-music-charts`), keyed by the SHA-256 of each chart file, so a folder dropped again, or reloaded, lists its charts without parsing them again. A new build clears what an earlier build parsed. The Local data viewer lists the new database.
  - Once a RANDOM MIX run is over, played through or given up, and its result left, the select screen offers to save it: the dialog names the course by the date and time the run ended (editable), lists every stage drawn, and shows the settings the run started with, read-only. Saving keeps the course as one of your own, which the next draw no longer replaces. A NONSTOP RANDOM MIX now takes 1-99 stages, as an EXPERT one does, and a RANDOM MIX of any counted length is kept as its folder's newest course (only an endless run is not); your courses now keep every stage. Exporting your courses as `.lr2crs` writes each course's first five stages, the ones LR2 plays. A course result with more stages than the skin lists scrolls its stage list so every stage is shown.
  - Say what the picked options do to a play's record before it is played: a **Record kept** row on the Options dialog's Play tab and the select screen's status line when an option changes it. The result's status line states what the play did to its record, and the Scoreboard's line names the board a ranked play is on.
  - Options → Skin & display → Renderer picks WebGL 2 or WebGPU, and the player now draws with WebGL 2 by default: on a laptop's integrated GPU the play screen held its frame rate at 1920 × 1080 with WebGL 2 (135 fps) but not with WebGPU (about 80 fps). The pick is kept per browser and takes effect on the next load; `?renderer=` in the URL still overrides it.
  - On the result screen, T plays the chart again on the note arrangement it just had (a new one after an assisted play, as beatoraja does), and G steps the gauge graph through the ruleset's gauges, re-simulated from the play's replay.
  - Add **Target (beatoraja)** to Options → Replay / ghost: RANK A- to RANK MAX-, MAX or NEXT RANK. The built-in pacemaker's default label reads RANK AAA.
  - Add the ranking targets (IR NEXT, IR RANK, IR RANK TOP) and SCORE RATE with **Target score rate (%)** to the Options dialog's target. A ranking target reads the chart's Scoreboard ranking under the play's judge ruleset.
  - The Options dialog offers SP TO DP corrected (LR2), which leaves a DP-TO-SP merge unflipped where LR2's DP FLIP moves it out of reach; SP TO DP (LR2) now ignores DP FLIP on a doubled SP chart, as LR2 does.
  - Show chart load warnings on the Music Select and decide screens across skin families.
  - Fix the page freezing when a NONSTOP course starts or restarts from a large library: the stages' files are looked up ahead of the stitch a slice at a time, so the select screen keeps drawing, and the stitch itself no longer scans every file of the library.
  - Restore the missing scratch lane in the Be-Music Play icon and use scalable artwork for standard and maskable install icons.
  - Explain that Fixed key 2P targets CONVERGE and CONVERGE corrected and has no effect on RANDOM.
  - Fix a RANDOM MIX narrowed by difficulty that started nothing after OK. When every chart that fits changes BPM (common for ANOTHER or INSANE), the BPM range leaves no chart that can be stage 1, while the dialog still counted matches and accepted OK. OK now checks for a chart that can be stage 1 under the draw settings and, when none can, keeps the dialog open and says to widen the BPM range or limits. The dialog's draw settings also gain Draw charts whose BPM changes (on by default): stage 1 may then change BPM, and the BPM limits and range place a chart by its max BPM, so charts with BPM changes are drawn too. Off, LR2's rule applies, where a BPM range limits stage 1 to charts that keep one BPM.
  - Fix a NONSTOP RANDOM MIX of four or five stages that often failed to start with "cannot stitch the NONSTOP course: id-space": stages with many keysounds are now stitched together however many keys they use. The RANDOM MIX dialog's Keys are now radio buttons: one key mode per mix, EXPERT and NONSTOP alike, as LR2 draws in one key mode. With several picked, the match count counted charts a run could not reach and a run whose stage 1 came from a key mode with few charts came out shorter than asked. Conditions saved with several key modes open on one of them (7 keys when they included it).

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/chart-parser@0.7.2`, `@be-music/chart-source@0.8.0`, `@be-music/player-browser@0.19.0`, `@be-music/player-engine@0.18.0`, `@be-music/player-scene-model@0.9.0`, `@be-music/player-skin-sdk@0.12.0`, `@be-music/player-ui@0.9.0`, `@be-music/skin-beatoraja@0.8.0`, `@be-music/skin-lr2@0.7.4`

## 0.13.1

### Patch Changes

- 02ce548: Give Synesthesia a decide screen, and lead a RANDOM MIX result back to the select screen.
  
  - Start loading the play the moment a chart is picked on the select screen, when a decide screen follows, instead of after the select screen's launch animation, so the wait before the play is shorter.
  - Hide the site header as soon as a chart is picked instead of when the decide screen appears, so the stage no longer jumps in size in the middle of the launch animation in a window.
  - A RANDOM MIX's result now always leads back to the select screen. With Loops above 1 or Infinity in the RANDOM MIX dialog, a key on the result started the next run instead, and on AUTO its decide screen went straight on into the play, so there was no way back to the select screen. The dialog no longer asks for Loops: each RANDOM MIX is one draw, and deciding the bar again draws a new one.
- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-skin-sdk@0.11.1`, `@be-music/player-browser@0.18.0`, `@be-music/player-engine@0.17.0`, `@be-music/chart-parser@0.7.1`, `@be-music/player-scene-model@0.8.1`, `@be-music/player-ui@0.8.1`, `@be-music/skin-lr2@0.7.3`, `@be-music/skin-beatoraja@0.7.3`

## 0.13.0

### Minor Changes

- e7926a5: Pick PRACTICE bars on the chart, set RANDOM MIX conditions, and show a camera in the BGA frame.
  
  - PRACTICE picks its range on the chart: with PRACTICE on, starting a chart opens its score, where a press on a bar plays that bar alone (another bar cuts it short), Shift or a drag picks a run of bars, and Start practice loops them (the whole chart with none picked). The dialog also sets GAUGE TYPE, GAUGE CATEGORY, GAUGE VALUE, JUDGERANK and TOTAL (saved with the settings, so it opens on the last values), and Play without practice plays the chart as a regular play this time, leaving PRACTICE on. Each chart's pick is kept for the page's life, so a retry loops the same bars. The START TIME / END TIME settings and the note-density range picker are removed from Options; settings saved with them still load.
  - The PRACTICE bar picker starts its score at measure 1 when measure 0 is empty, and a run of bars picked (Shift, a drag) now sounds whole once it settles, cutting the audition playing, as a press on one bar does.
  - The PRACTICE bar picker skips a measure 0 that only holds BGM, BGA or tempo setup. A PRACTICE play's MY BEST on the score graph now paces against the best record cut down to the bars looped (the best EX score times the share of the chart's notes in those bars) instead of the whole chart's best.
  - Deciding a RANDOM MIX bar no longer freezes the page on a large library: it used to hash every chart file and resolve every chart's tempo map at once, and now reads a chart's BPMs only when a draw walks it and hashes only the charts drawn. A RANDOM MIX now opens a dialog first that sets the key modes, a level range or the difficulties, the number of stages and the number of loops (either count can be Infinity); OK starts the mix from the charts that fit, and the dialog opens on the conditions last confirmed. An endless mix draws each stage as the run reaches it. A draw of more than five stages, or an endless one, is played without being kept as a course.
  - The dialog also sets the RANDOM MIX draw settings from Options → Course → My courses (favorite level, BPM range, max and min BPM) and, for a NONSTOP mix, the connection, and it remembers what was entered even when it is cancelled. My courses no longer lists the level limits and stage count, which the dialog now sets.
  - With the new Estimate a missing #DIFFICULTY option (on by default), narrowing by difficulty also takes a chart that names no `#DIFFICULTY`, by the difficulty the library estimates for it from its names or note count, as the select screen lists it.
  - A new Camera tab in Options shows a camera in the play's BGA frame instead of the chart's BGA, to film your hands on the keys or your face for a stream. Pick any camera (Allow camera access names them), mirror it, check it in a preview, and switch it during a play. The camera opens only during a play with the setting on, closes on every other screen, and the play falls back to the BGA when the camera is unplugged or its permission is taken back. The picture is not sent anywhere; a Capture recording includes it.
  - Charts without `#DIFFICULTY` are shown, sorted and filtered under the difficulty their subtitle, title brackets or file name suggest, else their note count gives, marked on the built-in skins with `?` (`HYPER?`) or, from the note count, `??` (`HYPER??`); LR2 and beatoraja skins draw them under that difficulty.
  - Help's Usage tab now explains the chart select search: plain text matches the title, subtitle, artist, genre or file name ignoring case, and text that starts with `?` is a chart filter (SQL `WHERE` clause with `ORDER BY` / `LIMIT`), with the columns it reads and examples that a test runs through the search. The old line said the search only covered the title, artist and genre.
  - While Play reads the Scoreboard account, the header, the start card's Scoreboard row and the Options dialog's Account field show shimmering placeholders the size of what replaces them, instead of flashing "Sign in", "Checking account…" or "Not signed in" and then shifting the layout. The start card takes the shape it had on the last visit, and the replay slots card no longer calls a slot empty before the slots have been read.
  - Options that the other options make meaningless stay in place, dimmed and disabled, instead of disappearing: the hi-speed modes' speeds, HS-FIX and Hi-speed while another mode is on, the CUSTOM JUDGE windows while it is off, EXTRA's minimum level, Scroll ADD's section lines and rate, and the long-note add rate. Turning one on no longer moves the rows under the pointer.
  - Fix skins drawing with the browser's default fonts after the player became cross-origin isolated: the service worker had cached the Google Fonts stylesheet as an opaque answer, which a COEP page cannot read back, so the stylesheet failed to load. The worker now fetches the fonts with CORS, never stores an opaque answer, treats an unreadable cache entry as a miss, and drops the old fonts cache on activation.

### Patch Changes

- Updated dependencies: `@be-music/skin-beatoraja@0.7.2`, `@be-music/skin-lr2@0.7.2`, `@be-music/service-web-theme@0.5.0`, `@be-music/player-browser@0.17.0`, `@be-music/player-engine@0.16.0`, `@be-music/player-scene-model@0.8.0`, `@be-music/player-skin-sdk@0.11.0`, `@be-music/player-ui@0.8.0`

## 0.12.0

### Minor Changes

- 1b42f04: Choose when plays go to the Scoreboard, and polish Options, Help and guest accounts.
  
  - Options → Scoreboard → Submit when sends a play only when its EX-SCORE improves (a chart's first play is always sent), or every time. A play that is not sent says so on the result screen.
  - Call guest accounts guests, and say that a passkey, Google or Discord keeps one.
  - The Options dialog is regrouped so each tab holds one area: Play (Judge & gauge, Arrangement, Modifiers, Assist, Practice with the tempo, Replay / ghost), a new View tab (Hi-speed, Cover & LIFT, Effects, with Judged notes and Show invisible notes moved from the skin settings), Keys, Skin, Audio, Library (loading, records, the select screen's Sort and filters, courses, capture), Scoreboard, and Advanced (formerly Developer, now with the BGA video transcode). Every setting keeps its stored value.
  - The Options dialog gives every control its own help instead of one entry shared by several (the 1P and 2P options, each compressor setting, each lane key and screen operation), shows a label's source as a badge (`Scroll` with `beatoraja`, `Normal HI-SPEED` with `AC 32 measured`), lays the 5 / 7 / 10 / 14 KEY keys out in 1P and 2P panes, and heads the Screens keys by screen.
  - The Options dialog's help: a button's "?" sits inside it, right of its label, instead of wrapping onto a line of its own below the full-width button, and the help opens in the same black tooltip, pointing at the "?", as the header's icon buttons use.
  - The Options dialog's tab bars no longer wrap onto a second line: the dialog is wide enough for them in English and Japanese, and on a screen too narrow the tab bar alone scrolls sideways and keeps the selected tab in view.
  - Help's Keyboard tab draws a Mac keyboard on macOS (its caps, modifier order and key names such as Option, Command and Return) and a Windows keyboard elsewhere, and switches between a full-size keyboard and a laptop's, which has no navigation cluster or number pad and tucks the arrows into its bottom row. It starts on a laptop on macOS and on a full keyboard elsewhere.
  - Help's Keyboard tab keeps the screen and key map pickers and the keyboard at the top of the panel while the lists of operations scroll under them, so the keyboard stays in view when pointing at a line far down the list. On a phone the screen picker scrolls sideways on its own instead of the whole panel.
  - On a laptop keyboard, Help's Keyboard tab names a key the laptop lacks by the Fn combination that gives it and lights that combination: Fn+arrows for Home, End, Page Up and Page Down, fn+delete for a Mac's forward delete, and a Windows laptop's built-in number pad in the letter keys (Fn+M for Num 0 and so on). A key no combination gives, such as Pause on a laptop or the number pad on a Mac laptop, is marked "no key".
  - The Play header shows the signed-in player's avatar beside their handle, as the other services' headers do; it was missing because the player did not pass the avatar from the Scoreboard account.
  - The dev server isolates the page with `Cross-Origin-Embedder-Policy: credentialless` instead of `require-corp`, matching the deployed player, so Google Fonts and provider avatars load in development too.
  - The dev server titles the player page and its web app manifest "Be-Music Play (Development)", so an installed development player's window tells itself apart from production and the preview.

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.16.1`, `@be-music/player-engine@0.15.1`, `@be-music/player-scene-model@0.7.0`, `@be-music/player-skin-sdk@0.10.0`, `@be-music/service-web-theme@0.4.1`, `@be-music/skin-beatoraja@0.7.1`, `@be-music/skin-lr2@0.7.1`

## 0.11.0

### Minor Changes

- b8c1b0e: Improve player setup, keyboard controls, and offline use.

  - Load ZIP files dropped directly onto the player or selected with Open files. Keep ZIPs nested inside dropped folders unopened unless they are dropped separately.
  - Make Be-Music Play installable with an offline app shell and an Install button. Cache the FFmpeg core and UI fonts during service-worker installation on a best-effort basis, retry missing assets on use, and request persistent storage for installed players. Keep authentication, APIs, URL-loaded archives, and the embed page outside the offline cache.
  - Replace the Debug Menu with a localized Options dialog, grouped tabs, contextual help, and lane, START / SELECT, and screen-operation key configuration. Keep settings that apply live available during play; previously saved Debug Menu settings are not migrated.
  - Show each screen's configured keys in Help's Keyboard tab. Simplify the other Help tabs and place the language switch in the dialog header.
  - Add LR2 and beatoraja screen shortcuts, including fullscreen, screenshots, frame rate display, ranking links, saved replays, chart hash copying, folder AUTO play, and confirmation before closing the player window from select. Keep the library visible and explain how to close manually when the browser refuses the close request. Use Pause or Tab to pause gameplay; Space remains the pause shortcut for an embedded AUTO preview.
  - Reload dropped folders on the select screen to pick up added, changed, or removed charts. Retain chart difficulty and level edits and gameplay skin position and scale adjustments across plays.
  - Fix Options dialog horizontal overflow, restore gameplay focus after closing dialogs, align the inline search field with the skin, and persist compressor tuning resets.
  - Refresh the start screen, header controls, tooltips, and installed-window title bar. Render state-driven UI with Lit and reuse shared service authentication and header templates.
  - Load detected skins while their confirmation is open and retain them for later selection through Options even when application is declined. Recognize standalone beatoraja JSON themes by their headers.
  - Keep Help, Settings, and Exit full screen accessible in fullscreen, in that order. Pause active gameplay while Help or Settings is open without resuming a play the user had already paused.
  - Put replay slots, course creation, and skin configuration in reusable collapsible panels with configurable positions and persistent disclosure state. Slide page controls away during gameplay.
  - Match typed search text to the skin placeholder and preserve the authored skin aspect ratio in exported screenshots.

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.16.0`, `@be-music/player-engine@0.15.0`, `@be-music/player-skin-sdk@0.9.0`, `@be-music/service-web-theme@0.4.0`, `@be-music/skin-beatoraja@0.7.0`, `@be-music/skin-lr2@0.7.0`, `@be-music/player-scene-model@0.6.1`

## 0.10.1

### Patch Changes

- 5f49b3f: The page title and the Help dialog's title read "Be-Music Play" (they were "be-music web player" and "be-music player"), and the preview embed's label and skin author spell the product name Be-Music, matching the site header.
- 348f991: The replay slots and course maker cards no longer cover the Debug Menu: overlays now stack with the site header on top, then the Debug Menu, then every other card and panel.
- ab4c0a3: PRACTICE is quicker to set up and to repeat:
  
  - Debug Menu's PRACTICE folder shows the note-density graph of the chart under the cursor with a start and an end handle to drag (mouse or touch), so aiming at a passage no longer means guessing millisecond numbers. The handles snap to measure starts, the caption shows the range's times (m:ss.s) and measure numbers, and START TIME / END TIME follow the handles and the other way round. The picker shows only while PRACTICE is on and is disabled during a play like the other PRACTICE settings.
  - The play starts one bar before the bar the range starts in and loops one bar after the bar it ends in, instead of 1000 ms on either side, so each loop comes back in time with the music.
  - Loops no longer show NOW LOADING: when the range ends, it plays again at once in the same play screen, without decoding the chart's samples again, until ESC.
- d09cc8f: Quick retry (F5, and R on the result screen) of a chart with many samples reaches its first note much sooner: its decoded samples are kept from the play before, so NOW LOADING no longer waits for them to decode again. The retry is still a fresh play with a new replay and RANDOM draw. The kept samples are freed on going back to the select screen, on starting another chart and when the page is left (`pagehide`).
- Updated dependencies: `@be-music/player-browser@0.15.0`, `@be-music/player-engine@0.14.0`, `@be-music/player-scene-model@0.6.0`, `@be-music/player-skin-sdk@0.8.0`, `@be-music/skin-beatoraja@0.6.1`, `@be-music/skin-lr2@0.6.1`

## 0.10.0

### Minor Changes

- d685a4e: New play option Debug Menu → Play options → **ANY KEY (PC)** (off by default, shown with the DX Mode judge rules only): whichever key you press takes the nearest note on any lane, the scratch included, and a long note stays held until that key is released. As on the PC edition, a play with it saves no record and is stored unranked on the Scoreboard. It is disabled during a play, and a replay plays back with the switch it recorded.
- 747d1f2: The player now keeps a dan rank: clearing a GRADE course named after a dan (`七段`, `発狂皆伝`, …) keeps the highest dan per judge ruleset and key mode, and the select screen of a be-music skin shows it. Only runs played from now on count; earlier course records are not read back.
- 0ce57a6: New replay ghost in Debug Menu → Play options → Replay / ghost (off by default):
  
  - **Ghost** picks the replay: OFF, OWN BEST (the chart's replay slot with the highest EX score), REPLAY SLOT 1-4, SCOREBOARD TOP (the replay of the chart's top run under your ruleset) or REPLAY FILE, chosen with **Ghost replay file…**.
  - **Ghost mode** picks how it shows: SECOND PLAYFIELD (beside the play on the built-in skins, for 5 / 7 KEY single play), PACEMAKER (the ghost's EX score at the notes you have judged, as the score graph's pacemaker and the target numbers on every skin family), or PACEMAKER + LANES (the pacemaker with the ghost's key presses and judgments over your own lanes on the built-in skins).
  - **Ghost status** says whether the chart under the cursor can show the pick and why not.
  
  The ghost never touches your records, replays or Scoreboard submission. Its controls are disabled during a play and on a course.

### Patch Changes

- 68b18d8: The embed preview's ← / → seek five seconds only during AUTO play, as the main play does, and no longer seek while the viewer plays (`mode=play`). Help says the arrows seek in AUTO play.
- f2de2f7: Assisted plays no longer raise local best scores. Each play is recorded by its judge ruleset's assist rule: an assisted play moves only its limited lamp and its play count, LR2's D-BATTLE, SP TO DP and EXTRA MODE keep a lamp of their own, a `no-save` play (That-Which-Must-Not-Be-Named's BATTLE) keeps nothing, and an assisted course stage or run leaves the records alone. A play given up with ESC is recorded once its replay is ready, so the same rule applies to it. Records stored before this change keep their values.
- bac8220: The built-in play screen shows the signed-in Scoreboard account's name.
- 8484705: A GRADE / EXPERT course stage no longer updates the record of a chart whose NOTES COPY makes it a double-play chart outside the course, because the stage plays it single.
- f02678d: Courses you made can be registered for IR, from an LR2 skin's button 253 or the My courses dialog (after a confirmation), so their runs are ranked; a registered course's connections and constraints can no longer be changed. Courses saved without the flag now read back unregistered rather than ranked, so no course turns read-only without being registered.
- 36bba94: The collapsed Debug Menu keeps its normal width on phones instead of a separate 116px width. During play it still shrinks to the corner tab so it does not cover Pause.
- 08f542c: Dragging a chart onto the player no longer lights a frame around the stage. The drop card is the only reaction.
- bc6428e: The Help dialog no longer jumps and recenters when the open-source license list replaces the loading line.
- 55b6cc1: The player shell, sign-in, loading, course maker, replay prompts and embed preview follow the browser language, in Japanese and English.
- a35d409: Old local saves are ignored: replay slots, made courses, skin settings, chart best records, and debug menu settings are written as version 0, and any other version is treated as absent.
- 60bd043: The player shows a Beta badge beside its title and in the corner of the embed preview, and the start screen and Help say Public Beta and that data may be deleted without notice, in English and Japanese.
- 7f97b2e: The Debug Menu offers play options under every judge ruleset instead of only their source's:
  
  - Every lane and battle option, grouped by source with the ruleset's own first: RANDOM, S-RANDOM and CONVERGE once per source (RANDOM (LR2), RANDOM (beatoraja), ...), BATTLE (LR2) two-player play also under beatoraja rules, and BATTLE (beatoraja) and BATTLE (DX Mode) apart. Saved settings with a bare RANDOM, S-RANDOM, CONVERGE or BATTLE are read as the qualified value of the ruleset they were saved with.
  - ADD LN / CN / HCN / ALL and their add rate.
  - Seed 1P / 2P, since every lane option is now seeded.
  - PRACTICE: GAUGE TYPE lists the ruleset's own gauges, GAUGE CATEGORY shows under beatoraja only, and JUDGERANK and TOTAL hide under AC.
  - Gauge auto-shift, whose lowest gauge reads as the ruleset's gauges (EASY or GROOVE under LR2).
  
  The Scoreboard status line names the rulesets that judged a play only up to its failure or could not judge it at all.
- 0d3167e: The player uses the shared site header and stays dark. The play header spans the viewport, with the brand at the left edge and the actions at the right. Settings sits where other sites put Play and toggles the Debug Menu, and a fullscreen button sits beside it. Fullscreen covers the play surface with the Debug Menu inside it, which fullscreen used to hide, and leaves the site header and footer outside it.
- d1a25bb: Dropping charts hashed every chart in the library again to match courses, even with no course to match. It now hashes them only when a course with fixed stages needs them, which took about 17% off loading a 34-track folder.
- 68b18d8: Google and Discord in the player's sign-in and sign-up dialogs were disabled and labelled coming soon, so they now start Accounts the same way a passkey does. Each button shows its provider's mark (a Google G, the Discord logo, a passkey) beside the label, and the Google and Discord buttons no longer sit flush against each other.
- c575bf0: The player loads only the web fonts a skin draws with (Orbitron and M PLUS 1p for Synesthesia), no longer Anton, Azeret Mono, Dela Gothic One, Inter, LINE Seed JP or Michroma, and the page uses the system faces in place of Geist.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/chart-parser@0.7.0`, `@be-music/chart-source@0.7.0`, `@be-music/player-browser@0.14.0`, `@be-music/player-engine@0.13.0`, `@be-music/player-scene-model@0.5.0`, `@be-music/player-skin-sdk@0.7.0`, `@be-music/service-web-theme@0.3.1`, `@be-music/skin-beatoraja@0.6.0`, `@be-music/skin-lr2@0.6.0`

## 0.9.0

### Minor Changes

- 09f608e: The embed can switch between the AUTO preview and the viewer's own play without changing `?mode=`: an **AUTO** checkbox sits in the chart list's header and under the play button of a single chart, starting from `?mode=`. Changing it under the play button loads the play again in the other mode.
- c3ed85d: On a phone or tablet, and wherever the browser asks to save data, the embed no longer starts downloading the track as soon as it opens: it shows a **Load** button with the archive's file name and size, and downloads once it is pressed.

### Patch Changes

- 66774dc: The embed's lanes now reach down to just above the seek bar without running under it: on a phone held upright they stopped well short, on a phone held sideways the judgement line sat under the seek bar, and a DP chart on a phone held upright had the controls over its lanes.
- Updated dependencies: `@be-music/player-browser@0.13.2`

## 0.8.1

### Patch Changes

- 981a5b4: A tap or click on the stage no longer pauses the viewer's own play in the embed (`mode=play`): it is part of playing, not a request to stop. Pause with the controls bar or the play's pause key instead. The AUTO preview still pauses and resumes on a click.
- 233cefd: A phone or tablet had no way to leave an embed's play for the chart list before the chart ended, since Escape is its only exit. A paused play now shows **Back** under the play button, which leaves the play for the list (or the replay button).
- Updated dependencies: `@be-music/player-browser@0.13.1`

## 0.8.0

### Minor Changes

- c5b9b22: The embed can now let the viewer play a chart instead of only previewing it: add `mode=play` to `/embed/?track=…` to play with the default lane keys, judged as a normal play without seeking. While playing, M and F are lanes, so the mute and full-screen shortcuts apply only before the play starts. `mode=preview` or no `mode` keeps the AUTO preview. Neither mode records a replay or score.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-browser@0.13.0`, `@be-music/player-engine@0.12.0`, `@be-music/chart-parser@0.6.0`, `@be-music/chart-source@0.6.0`, `@be-music/shared-utils@0.7.0`, `@be-music/player-skin-sdk@0.6.0`, `@be-music/player-scene-model@0.4.0`, `@be-music/skin-lr2@0.5.0`, `@be-music/skin-beatoraja@0.5.1`

## 0.7.0

### Minor Changes

- 20ef2c4: Add **BPM change warning (AC)** to Debug Menu → Play options, saved with the other settings and described in the Help.
- 3cbe1f1: Replay a whole course from its course replay: dropping a `*.bmcourse.json` (or picking it with Open files) plays the recorded run back as its course once every stage chart is loaded, each stage from its own replay with its recorded carry-in, showing each stage's result and the course result, and stopping where the run stopped. A NONSTOP run plays its stitched replay as one chart. A course replay keeps no record, saves no replay and submits nothing to the Scoreboard, and a dialog lists the stage charts that are missing. A dropped `*.bmplay.json` whose chart is not loaded now names it in the same dialog and returns to the select screen, instead of leaving the screen blank.
- 88859bb: Add the embed page `/embed/?track=<URL>`, a preview of a chart archive for iframes. A track with several charts lists them with each chart's `#STAGEFILE` (or its `#BANNER`), a single chart (or the one `&chart=<file name or path>` names) waits behind a play button, and the chart plays in AUTO with the lanes on the left and the BGA as large as fits beside them (above them on a tall screen), with the play status beside or under it. Video-player controls (a thin seek bar, mute with a volume slider, full screen, a click on the picture to play or pause, keyboard shortcuts) fade out with the pointer after 3 seconds without input during a play. A progress bar shows the download and the reading of the charts. Like a video, the preview plays its sound with an iPhone or iPad in silent mode. A play ends back on the list, or on a replay button.
  LR2 and beatoraja course files inside the archive can be previewed with `course` and an optional `courseName`: EXPERT and GRADE stages play in order with carried gauge and combo, and LR2 NONSTOP courses are stitched as in the player.
- e398549: Add **Local data…** to Debug Menu → Library & records: a read-only view of what the player keeps in this browser (its `localStorage` keys, its IndexedDB databases with their records, and the storage estimate), with each value shown on demand and a replay slot's compressed replay readable as JSON.
- 4573a2a: Add LR2's RANDOM MIX bar to MY COURSES and MY NONSTOP: deciding it draws a course from the library by the RANDOM MIX settings in the key filter's key mode and plays it (AUTO plays it on AUTO), keeping the draw as the folder's newest course `RANDOM MIX` until the next draw replaces it. The settings are edited with an LR2 skin's buttons 260-266 or in Debug Menu → Course → My courses…, and are kept in this browser with the courses.
- 9f91b58: Keep up to four replays per chart and per course in the browser, as beatoraja does: save a play into a slot on its result screen (keys 1-4, a beatoraja skin's replay buttons, or the replay-slot card on the built-in, Native and LR2 skins), give each slot an auto-save rule in Debug Menu → Library & records → Replay slots (by default slot 1 keeps the best EX score, slot 2 the best clear lamp, slot 3 the fewest BP and slot 4 the latest play), and replay a slot from the select screen. Replays are stored gzip-compressed in their own IndexedDB database (`be-music-replays`) under a 500 MB budget; past it the lowest-scoring replays are removed first.
- c70151a: With Submit to Scoreboard on, a play at another tempo (finished or given up with ESC), a course run with a stage at another tempo and a run of a made or random course are now sent instead of skipped, and the status line says when the Scoreboard stored one without ranking it (#788). Fully AUTO plays and replay playback are still not sent.
- dc961da: Offer Native (DOM screens around a canvas playfield) alongside the Canvas skins in the built-in skin picker. Search shortcuts go to its search input, and the double-click fullscreen toggle and the phone's first-tap fullscreen work on its screens.
  Group skin settings into Built-in, LR2 and beatoraja tabs and confirm detected skin imports before switching, keeping the current skin when canceled while still importing dropped charts.
- 81dbdb1: Replace lil-gui with Tweakpane throughout the Debug Menu and skin configuration. Use native action buttons, read-only multiline status monitors, an FPS history graph, mutable theme lists, and tabbed skin options with 2D position controls. Preserve remembered folder states, live settings, play-time locks, and recording feedback.

### Patch Changes

- 7e0797c: Rename the That-Which-Must-Not-Be-Named ruleset in the judgment ruleset selector, and store new best records under its new id.
- 3e36e28: The player's HTML chrome (dialogs, buttons, cards, inputs, the embed overlay, drop, help, search and the Debug Menu) uses Basecoat and its primary and destructive colors, the same components as the other services, instead of the old gold accent. The playfield stays on the skin.
- 3f39d5d: Allow intended-placement NONSTOP courses to include bmson stages and identify the mixed stitched play as a bmson chart.
- 7b3a2d3: Type `?` and an SQL filter in the select screen's search to list the charts it selects, such as `?level >= 12 AND score.clear < 5` (beatoraja's random-course filters, with `score.` and `information.` columns). While the filter does not parse, the search field is marked and the reason shows under it. Random courses now filter by the player's best records too.
- 61ba600: Remember every Debug Menu setting immediately, and restore it after Safari deletes script-written storage. Keep reset retries across visits, prevent late responses from reverting edits, and persist individual skin resets.
  Move settings, best records and saved courses from the former demo storage namespace to the player's without overwriting current data.
- 5dc9dd3: A single play quit with ESC is now saved as a FAILED play, as LR2 and beatoraja save one, and sent to the Scoreboard: before, it returned to select with no record. Every play's BP now also counts the notes it never judged, so a play that dies early no longer lowers the best BP; existing records are left as they are.
- ef7acdf: Wire LR2 and beatoraja theme stop sounds into gameplay so failed stages play their stop cue.
- ad17009: beatoraja Lua skins spend less time per frame: the bundled fengari-web is patched to clear Lua stack slots by assignment instead of `delete`, which left the stack array holey on every call and return. Evaluating ModernChic's per-frame Lua functions takes about 2.3x less time on the play skin and 3.2x less on the music select skin.
- c8c795f: Show the shared service footer on the player's start screen, and leave the help overlay's build line at the bottom of that dialog.
- b5c2d3f: Rework the Help:
  
  - Usage covers Native, the 2P seventh key, PMS keys, the lane cover keys, seeking, courses and saved settings. It had still listed two built-in skins and six 2P keys.
  - A new Options tab describes every Debug Menu control folder by folder, the play options included, and when each control appears.
  - Open source lists the third-party packages the build actually includes, read from the bundled modules (with the stylesheet's frameworks and the served ffmpeg core), instead of walking dependencies: packages it missed (Lit, fengari, alien-signals, Tailwind CSS, Basecoat) are listed, type-only and tree-shaken packages are not, and packages that publish no LICENSE file show their upstream text (@ffmpeg/core's says where its GPL source is). Each license text starts folded, and the list loads when the tab opens.
- 0468a86: Keep successful random-course draws as fixed bars in their source folders, with local timestamps and unique identifiers, so the same stages can be played again. Retain the latest 100 draws for the session and return the cursor to the new bar.
- cf4db8d: Skin system stays available during a play and swaps the drawing family without ending the chart, and so does dropping an LR2 or beatoraja skin during a play; a drop that also brings charts still returns to the select screen. The other skin controls stay disabled during a play, and the select screen uses the new family when the play returns.
- 538c803: Debug Menu's **Auto judge timing** picks OFF, beatoraja's calibration, or LR2's ON or SILENT under every judge ruleset, and **Judge timing (ms)** is the timing both move. The Help describes the modes (#777).
- d6fef07: Add a Debug Menu Audio switch, Peak gain (next play), that stays off until it is turned on for the visit.
- 5fde662: Starting a chart with a lane option that does not fit it (for example beatoraja CONVERGE on a 7KEY chart) no longer leaves the play screen black: a dialog names the option, and closing it goes back to the select screen to change it.
- e6ae625: Expose every new play option in Debug Menu with saved preferences, offering each ruleset its own choices and locking the ones a running play cannot change: HS-FIX including START BPM (kept in sync with the select screens), the four AC 34 display-area information choices and the per-side cover settings, independent AUTO SCRATCH sides, the source-specific LEGACY NOTE and LN REMOVE, AC 34's A-SCR & LEGACY NOTE preset in one action, EX-HARD for beatoraja and AC rules with HAZARD labelled apart, ASSIST EASY for beatoraja and ASSISTED EASY for AC rules, and the other judgment, hi-speed, view, arrangement, modifier, gauge, battle and PRACTICE options.
  The options that only transform the chart or the view are offered under every judge ruleset and kept when Judgment windows changes: HS-FIX CONSTANT, CLASSIC / Normal / FLOATING HI-SPEED and the fixed display area, scroll and mine modifiers, both EXTRAs, 7 TO 9, BATTLE AS / D-BATTLE / SP TO DP, the source-specific lane options, SYNCHRONIZE / SYMMETRY RANDOM, M-RAN, and Reuse previous arrangement (for a play under the same rules). Choices the new ruleset does not support are reset (#774).
  A replay restores each recorded AUTO SCRATCH side on its own, and an older replay's combined switch applies to both sides.
  A battle mode plays on the converted chart's LR2 play skin, PRACTICE starts again after each run, and a two-player result stays out of the records and the Scoreboard while its replay is still saved.
- f459bc1: Drop the hidden Phantom and Lattice skins and the "Add Lattice" button. "Add skin" (a skin module from a URL) stays hidden behind `ADD_SKIN_ENABLED`.
- b074173: Add a persistent Audio mute switch that silences all player sounds while retaining the master volume setting.
- 59b0324: Keep bulk chart imports, ZIP expansion, and WSOLA time stretching off the main thread. Add a persistent Debug Panel CPU worker setting, defaulting to half the browser-reported logical CPU count, rounded down with a minimum of one.
  
  Add a persistent Tempo enable switch that bypasses the saved percentage when off, and make WSOLA the default and first keep-pitch algorithm.
- Updated dependencies: `@be-music/skin-beatoraja@0.5.0`, `@be-music/player-engine@0.11.0`, `@be-music/player-browser@0.12.0`, `@be-music/chart-model@0.7.0`, `@be-music/chart-parser@0.5.0`, `@be-music/chart-source@0.5.0`, `@be-music/player-scene-model@0.3.0`, `@be-music/skin-lr2@0.4.0`, `@be-music/player-skin-sdk@0.5.0`, `@be-music/service-web-theme@0.3.0`, `@be-music/shared-utils@0.6.0`

## 0.6.1

### Patch Changes

- 04ac1ff: Display the build timestamp and source revision in the start-card and help footers without covering the playfield.
  
  Rename the package from `@be-music/player-web-demo` to `@be-music/app-play` to identify its role consistently. Update imports and package filters to the new name.
- bae00ea: Use chart-based navigation, image, and best-record names, and replay terminology for saved recording data and controls. Update the test hook to expose chart bars and chart counts consistently.
  
  Align help, course messages, loading statuses, and replay controls with the chart and replay vocabulary.
- Updated dependencies: `@be-music/skin-beatoraja@0.4.0`, `@be-music/chart-model@0.6.0`, `@be-music/chart-parser@0.4.0`, `@be-music/chart-source@0.4.0`, `@be-music/skin-lr2@0.3.0`, `@be-music/player-engine@0.10.0`, `@be-music/player-browser@0.11.0`, `@be-music/player-scene-model@0.2.0`, `@be-music/player-skin-sdk@0.4.0`, `@be-music/service-web-theme@0.2.0`

## 0.6.0

### Minor Changes

- dfc7a17: Offer course playback, recording, Accounts sign-in and Scoreboard submission in the browser player.
  
  - Load LR2/beatoraja courses and difficulty-table courses, create and persist EXPERT/NONSTOP/GRADE courses, edit constraints and connections, and export course files. New user-created courses start unranked.
  - Submit eligible manual single plays and complete course runs to Scoreboard, retain local records, and replay or retry with the recorded mode and random outcomes.
  - Add tempo/pitch controls, persistent hi-speed, automatic render-resolution selection, MP4/WebM recording and silent-mode audio support on compatible mobile browsers.
  - Consolidate the start screen, provide in-place chart search only on the select screen, and organize everyday settings in the Debug Menu.
  - Preserve recordings, browse selection, records and scene flow across retries, drops, reloads and theme changes.
  - Open Accounts for sign-in and account management, and link rankings to the Scoreboard host of the same environment.
  
  The deployment Worker is provided by `@be-music/worker-play`.

### Patch Changes

- Updated dependencies: `@be-music/skin-beatoraja@0.3.0`, `@be-music/chart-model@0.5.0`, `@be-music/chart-source@0.3.0`, `@be-music/skin-lr2@0.2.0`, `@be-music/chart-parser@0.3.0`, `@be-music/player-engine@0.9.0`, `@be-music/player-browser@0.10.0`, `@be-music/player-scene-model@0.1.0`, `@be-music/player-skin-sdk@0.3.0`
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
- Updated dependencies: `@be-music/player-browser@0.9.0`

## 0.4.0

### Minor Changes

- The demo's Debug Menu gains controls for the new player features, and the page is easier to use full screen.
  
  - A built-in skin picker (Synesthesia by default), a _Skin effects_ level, and an _Add skin_ folder that adds the optional Lattice skin or a skin module from a URL (after a trust prompt); every registered skin's fonts are preloaded so its first frames don't fall back to another face.
  - Volume and compressor sections: master, keysound, and BGM volume, plus live tuning of the key, BGM, master, and legacy compressors.
  - Double-clicking the canvas toggles fullscreen, and the help button sits centred along the bottom edge.

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.8.0`, `@be-music/skin-lr2@0.1.6`, `@be-music/skin-beatoraja@0.2.0`

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/skin-lr2@0.1.5`, `@be-music/player-browser@0.7.0`

## 0.3.1

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.6.2`, `@be-music/skin-lr2@0.1.4`, `@be-music/skin-beatoraja@0.1.2`

## 0.3.0

### Minor Changes

- 4f07cfa: Cloudflare Workers hosting and URL-based archive auto-load for the demo.

  - Serve the built SPA from Workers Static Assets and stream the ~31 MB ffmpeg.wasm core (over the 25 MiB per-file asset limit) from an R2 bucket through the Worker.
  - `deploy:cf` runs an md5-gated R2 sync before `wrangler deploy`, re-uploading the wasm core only when `@ffmpeg/core` actually changed (`cf:r2:push` forces an upload); CI keeps using `build:cf` + `wrangler deploy` and never touches R2.
  - Open the page with `?music=https://…/song.zip` and/or `?skin=https://…/theme.zip` to auto-load a chart archive and apply a skin at boot — the archive's charts are listed in the select screen. Cross-origin archive links are fetched through the demo proxy and must use HTTPS.

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.6.1`

## 0.2.7

### Patch Changes

- cd933ce: Update the demo shell for the rearranged default gameplay layout (`index.html` / `styles.css`) and follow the new chrome-injection seam in `main.ts`.
- Updated dependencies: `@be-music/player-browser@0.6.0`

## 0.2.6

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.5.1`

## 0.2.5

### Patch Changes

- 5b3f2f6: `discoverLr2Themes` scopes its return to `LR2files/Theme/<name>/`, which dropped shared `LR2files/` siblings (`WallPaper/`, `Bgm/`, `Sound/`, …) from the file list handed to the skin loader. The LR2 default select skin references its backdrop via the wildcard `LR2files/WallPaper/Select/*.bmp`; without the siblings the lookup failed and the select scene painted black. Union the theme's own files with all other files under `LR2files/` that aren't part of any other theme subtree, so wildcard `#CUSTOMFILE` assets resolve as before.
- Updated dependencies: `@be-music/player-browser@0.5.0`, `@be-music/skin-lr2@0.1.3`, `@be-music/skin-beatoraja@0.1.1`

## 0.2.4

### Patch Changes

- 6660d40: Help modal now documents beatoraja skin support alongside Lunatic Rave 2. The verified-skin note lists LR2 default, beatoraja default (`skin/default`), `ModernChic`, and `GdbG Original Skin`. "LR2 skin's PLAY / PLAY OPTION" wording is generalized to "the active skin's" since both rendering paths surface those buttons. Mirrored across the English and Japanese help panes.

## 0.2.3

### Patch Changes

- 09f8a2b: Add a beatoraja-theme path alongside LR2 themes: a "Beatoraja preview" folder in the debug menu, a variant dropdown (`7` / `5` / `14` / `10` / `9`), and an "Open preview" button that mounts `BeatorajaPlaySkinPreviewScene`. Texture caches are memoized per entry path, and skin-options panel state persists across mid-edit `replaceSkin` round-trips.

- Updated dependencies: `@be-music/skin-beatoraja@0.1.0`, `@be-music/player-browser@0.4.0`, `@be-music/skin-lr2@0.1.2`

## 0.2.2

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.3.1`

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.3.0`

## 0.2.0

### Minor Changes

- 2e34f19: Initial Vite-based demo shell that wires `@be-music/player-browser` into a single-page app, with a lil-gui settings panel, a drop overlay, a browser-compatibility check panel, and a Help dialog (usage guide plus the Open-Source attribution list resolved at build time).

- e0ac739: The shared-engine path is the only playback path; the `useSharedEngine` opt-in flag and its Debug Menu checkbox are removed.

### Patch Changes

- Updated dependencies: `@be-music/player-browser@0.2.0`, `@be-music/skin-lr2@0.1.1`
