---
'@be-music/player-scene-model': minor
---

Add `buildLibraryCategories`, which lists a library by category (`LIBRARY_CATEGORIES`) for the built-in select screen. The host gives what only it knows through `LibraryCategorySources` and the names through `LibraryCategoryLabels` (`DEFAULT_LIBRARY_CATEGORY_LABELS` in English); a category with nothing to list is left out. The categories are:

- Library: every chart of the library.
- Favorites: the charts, the music (`chartMusicKey`) and the fixed courses marked.
- Recent: the charts played lately, the charts added lately with the newest first (`addedAtByChart`), and the courses played lately (`recentCourses`). A chart the player can no longer reach is listed by the row standing for it (`recentPlays`) instead of being dropped.
- Challenges: the charts on which a rival passed the player (`overtaken`), then the charts whose best record is just short of the next DJ rank or a FULL COMBO, the nearest first (`nearGoalFolder`, `nearGoalOf`), with any the host adds (`near`), then the library's charts nobody achieved yet (`unachieved`).
- Rivals: one folder per rival, as the host gives them (`rivals`). Its charts stay out of the library.
- Level (`levelFolders`), Difficulty tables and Courses.
- Records: a folder per clear lamp (`recordFolders`, `RECORD_CATEGORY_LAMPS`), with the charts played from outside the library under their lamps (NO PLAY lists the library's alone), and the charts of each Package by lamp and level with how many of them were played.
- Added from: the Packages, the creators and the sources the charts came from.
- Discover the Registry: what the Be-Music Registry offers to try (`explore`), whose charts stay out of the library, its levels and searches.

Favorites and Recent list charts outside the library too: those of the rivals and of the Registry's offer, and those the host keeps for them (`kept`).

What a `Library` and its folders can say for it:

- A `Library` can list its own `rootFolders` unsorted and search the whole library from any folder (`searchWholeLibrary`).
- A folder can say something of each of its charts (`chartNotes`, the `note` of a chart entry) and that it has nothing to list (`emptyLabel`), and keep its own order (`ordered`).
- A folder can be listed while it is read (`loading`, with a loading bar after its entries) and be read in parts: `browseWantsMore` names the next part (`moreId`) as the cursor nears the end of its list.

`BrowseState.folderFilter` (`FolderFilter`, set by the `folder-filter` command) narrows the open folder by text, source, whether a chart can be played, the recorded clear lamp and DJ level, and inclusive ranges of the level (fractions included), the initial BPM and the note count. It looks at the entries read so far and holds back the reading of further parts until it is cleared. `browseHiddenOfflineCount` counts the matching charts it hides because they need a connection.

`restoreBrowse` finds more places again:

- When the saved folders are not there, it opens the same folder where the tree lists it now (`locateLibraryFolder`) and finds the focused chart where the library lists it (`locateLibraryEntry`), also when the snapshot asks to `locate` it. In Records it returns to the same chart when a result moved it to another lamp's folder.
- A `BrowseSnapshot` can carry the folder filter (`folderFilter`), the positions of other key filters (`keyPositions`) and of folders visited lately (`folderPositions`), the sort chosen in each folder (`folderSorts`), and a second key for its bar (`otherFocusKey`), for a chart that one screen lists as loaded and another as the Registry's row.

A browse state can keep the order of the visible entries while a catalog is refreshed (`retainedOrder`). Sorting, filtering or leaving the folder clears it.
