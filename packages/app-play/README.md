[Japanese version](./README.ja.md)

# @be-music/app-play

The private Vite player application that wires folder/ZIP drops, LR2/beatoraja themes, the Options dialog and browser playback together, as services behind one scene router. The runtime it builds on is [`@be-music/player-browser`](../player-browser/README.md), which lists the player's features.

See the [Browser player implementation notes](../../docs/player-browser.md).

## Finding Registry charts

The built-in key filter cycles through 24 and 48 keys after 9 keys. Choose ALL to include other generic bmson key counts. The built-in select screen remembers the folder and cursor for each key filter. It saves up to 128 sort choices by key filter and folder path. Renaming a folder changes its path. Folders with a fixed order keep it. Type a title to search the library, registered sources, tables and the Registry. Local results remain available if the Registry takes longer than 15 seconds.

Select a Registry chart outside your library and open **Add to library**. Choose **Not interested** to hide that chart from new releases. You can still find it by searching or opening its package. Select it again to undo the choice.

Under **Options → Library → Catalogs**, you can restore all hidden charts or turn off discovery. Turning it off cancels pending discovery requests and stops automatic requests for new releases and public packages. Turning it back on keeps loaded pages and retries interrupted first pages. Search and library updates still use the network. These preferences apply to this browser.

On the built-in screen with LR2 controls, tap START then SELECT outside search to open the folder menu. Press 1 or 7 to switch categories, 6 to sort and SELECT to close. In chart lists, press 3 for playable charts only, 4 for the clear lamp, 5 for DJ level or 2 to clear filters. Use the chart level fields for decimal ranges.

On the built-in select screen, press **F9** to add or remove a favorite. Marking a fixed course leaves its stages alone. A favorite does not add a chart to your library. With the LR2 controls, press **F10** outside search to switch between music and courses when courses are available (with the beatoraja controls, F10 plays the folder in AUTO, as in beatoraja). From a difficulty table, F10 opens its courses when available. Press F10 again to return to the table. In a package, artist or team folder, F10 opens a fixed course with a matching stage. It prefers the selected chart, then other visible charts. Press F10 again to return with the folder filter intact. The player remembers each view’s position and sort for each key filter.

Select a fixed course to review its stages and rules. Choose Start to play or Back to keep browsing. Each stage shows its key count and source, plus level, note count and playing time when known. Local timing runs to the last chart event. The total appears only when every stage has an estimate. Audio and BGA estimates count known remote file sizes separately, once per file within each stage. The BGA estimate assumes playback is enabled. Caching and missing sizes can change the actual transfer.

When adding a package, artist or team, choose **Keep only in its folder** to play its catalog charts from **Added from** without listing them in Library or Level. A second subscription can still include the same chart. You can also exclude a single chart from the library and restore it from its source folder. Hiding a track keeps individually added charts visible. Restoring the track preserves individual exclusions. When signed in, Play syncs these choices for its Registry on a library refresh. Offline changes retry on refresh. If another session has saved newer choices, Play merges your unsent changes into them; where both changed the same item, the saved choice wins.

For a Bemuse server, external catalog or release manifest, select **Show only in source folders** beside its URL in **Options → Library**. Its charts remain available under **Added from → Folders and servers**. Another registration for the same chart can still include it in Library and Level. Clear the checkbox to include the source again. This setting syncs with your account and defaults to off.

In **Options → Library → Catalogs**, you can limit difficulty tables to playable charts for this session. The counts include charts with several releases to choose from and show the full total. The player can still look up hidden entries as you browse each level. When the browser reports that it is offline, charts that require a download cannot start. Adding a chart or marking a favorite does not download it.

Recent charts and courses are separate for each account and the browser’s guest. The player keeps the old shared history without displaying it. See [ADR 0066](../../docs/adr/0066-library-owner.md).

**Recent → Recently added** lists current library charts by the newest known registration date. It uses Registry subscription dates, external source registrations on this browser and explicit local imports in this session. A restored folder without a recorded date stays out of the list. Playing a chart does not change its registration date.

Under **Records → Packages**, choose a package, lamp and level. For example, **NO PLAY → 12** lists unplayed level 12 charts. Each chart shows how many charts you have played in that package out of the total included in the library. Under **Added from → Folders and servers**, **Local** groups charts by their top folder. **By directory** preserves subfolders and relative paths. A dot (`.`) lists files directly inside a directory that also contains subfolders.

To stop account sync, Registry search and catalog updates, enable **Local only on this browser** under **Options → Library → Catalogs** and reload. Play uses separate history and favorites shared by users of this browser profile in local mode. The setting survives a settings reset. Turn it off and reload to return to your account. The page and its static assets may still load from the network.

### Discovery and folder filters

**Be-Music Registry** comes first on the built-in select screen. It lists new releases, public packages and events, and these views of the releases:

- **Not played yet** lists the charts without a record on this browser.
- **Daily picks** lists up to 10 charts for each key mode, each from a different release. The picks change every day and stay within the levels set for Your Level.
- **Most played** lists the charts with the most players on the Scoreboard under the selected ruleset.
- **By level**, **By genre**, **By BPM**, **By artist**, **By creator** and **By title** group the releases. A creator is the artist or team that published the release on the Registry.
- **By year made** uses the year the chart files were last changed (UTC), and **Registry publication year** the year of publication.

Opening one of these views loads the remaining releases, so its groups are complete once **Loading…** is gone. Releases without a genre or a date are listed under Unknown.

Set the lower and upper limits for Your Level in Options → Library → Catalogs. Leave them blank to group charts under **By level** instead. **Registry publication year** groups releases by their UTC publication year on Registry and puts missing dates under Unknown. **By year made** groups them by the UTC year their chart files last changed, so a work uploaded years later stays with its own year; a release whose files carry no usable date is under Unknown. Events shows designated public packages. Open the package list to load more events. Refresh returns both lists to their first page.

In **Options → Library → Catalogs**, use **Check for catalog updates** to compare subscription and external catalogs against the current session. The preview leaves the selection unchanged and reports unreadable catalogs separately. A withdrawn catalog counts as changed. **Load more levels, years and events** requests at most one page per feed without opening a view. To filter a generic bmson chart, select its key count in Options. The built-in screen also cycles through the additional counts found in your library.

When a connection is unavailable, the built-in screen lists local charts and verified local copies first in mixed folders under Library, Favorites, Level, Records and Added from. Each group keeps its sort order. Recent, difficulty tables, search results, fixed lists and Scoreboard rankings retain their order. If the connection changes while you browse Library, reopen the folder to see the new order.

On the native HTML select screen, filter the open folder by text, source, initial BPM, note count, DJ level, clear lamp or playability. When offline, Playable only shows how many matching charts need a connection. Choose Include unplayable charts to restore them without clearing the other filters. Filtering pauses automatic paging. Switching to global search carries over only the search text.

### Offline copies

Open **Options → Library → Local folders** and choose a local folder to copy. Select only a folder whose entire contents you want to store. Confirm **Copy all files** to save a snapshot in the browser’s origin private file system (OPFS). Anyone using this browser profile can open it. This requires the directory picker and OPFS. You can cancel during the copy.

On a later visit, choose **List copies → Verify and open**. The player reads each saved file and checks its size and SHA-256 before opening the folder. These checks cover the bytes copied, not whether the original chart named all required assets correctly. If verification fails or the browser evicts the files, copy the original folder again. **Delete copy** leaves the original untouched. Reload to remove charts already open. This feature does not store Registry or Bemuse downloads.

### Controller shortcuts

On the built-in screen with the LR2 controls and a 1P gamepad, use the turntable or D-pad to move, key 1 to open, key 2 to return, key 3 to toggle a favorite and key 5 to switch between music and courses. Key 2 also cancels a pending Registry download. In course review and retry dialogs, use key 1 to confirm and key 2 to go back. LR2 and beatoraja retain their own lane mappings. After a chart’s lamp changes, returning to Records follows the same chart into its new lamp folder when possible.

### Selection performance

When you open or drop a folder with more than 128 charts, Play lists the files first, then parses the first 32 charts and opens the selection screen. You can play these charts while the rest load. Play keeps their relative paths and switches to the complete collection after parsing. A folder with a replay loads in full before playback.

On 2026-12-21, we ran `select-large-library.browser.test.ts` on an Apple M5 with macOS 27.3, headless Chromium 160.0.8195.19 and Node.js 26.13.1. The test warmed a list of 30,000 local charts in memory and generated 100,000 Registry IDs. It supplied two pages of 50 rows and simulated a stalled request. All 500 cursor moves reached the expected chart. Dispatch to frame data took less than 0.1 ms at p95 and 15.9 ms at most. For another 100 moves with two catalog updates that reversed the incoming chart order, the test mounted the standard Lit list and checked that each selected row was visible after two animation frames. This took 34.0 ms at p95 and 49.1 ms at most. This estimate falls within the 50 ms target. It excludes device input, physical display latency, real network requests and initial indexing.

On 2026-12-22, a separate headless Chromium 160.0.8195.19 run on an Apple M5 with macOS 27.3 used 30,000 in-memory rows sharing four parsed fixtures (`5key-sp.bms`, `10key-dp.bms`, `ln-9key-popn.bms` and `bmson-lines-resolution-test.bmson`). Building source folders took 19 ms and added 0.79 MiB of retained JavaScript heap after forced collection. With a separate request stalled, we appended five pages of 100 synthetic IDs before each of 200 moves of 37 rows. The cursor reached row 7,400 after 100,000 IDs. Updating a text output took 3.4 ms at p95 including page processing, or 17.4 ms to the next animation frame. The harness loaded no images and did not measure the full renderer, input hardware, parsing 30,000 distinct files or network transfers.

Registry and Bemuse tests use fixtures. This run did not verify deployed services, distribution rights, offline downloads or browsers other than Chromium.

## Usage

Start the player from the repository root:

```bash
pnpm run player:web
```

The player starts a Vite dev server. Drop a BMS/bmson song folder, an LR2 theme folder, a beatoraja theme folder, a ZIP, or a song folder and LR2/beatoraja theme folder together into the browser.

The player can also load archives from a URL: `?music=<zip URL>&skin=<zip URL>` (either parameter may be omitted) feeds the archives into the same pipeline as a drop. Cross-origin `https` URLs are fetched through the same-origin proxy route `/__url-load-proxy`, served by the Vite dev server and by the Cloudflare Worker.

Browser controls follow the selected skin family and key configuration; see [Browser player controls](../../docs/player-browser.md#options-dialog).

## Deployment

The Player Worker [`@be-music/worker-play`](../worker-play/README.md) serves this player's build. The deploy workflow uploads the ffmpeg.wasm core to R2 when the bucket lacks the installed `@ffmpeg/core` version (`cf:r2:sync`); to do it by hand:

```bash
pnpm --filter @be-music/app-play run cf:r2:push
```

The default SoundFont of KaleidBeat `.bmd` charts is in the same bucket. The deploy workflow builds and uploads it when the bucket lacks the current build; to do it by hand, with `ffmpeg` on the `PATH`:

```bash
pnpm --filter @be-music/app-play run cf:r2:push:soundfont
```

The build keeps the source release in Be-Music's cache folder (`BE_MUSIC_SOUNDFONT_SOURCE_DIR` names another), so it is downloaded from its author's repository once.

`build:cf` builds the player for the Worker, leaving the ffmpeg core out of Static Assets.
