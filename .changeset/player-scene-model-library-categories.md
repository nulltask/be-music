---
'@be-music/player-scene-model': minor
---

Add `buildLibraryCategories`, which lists a library by category (Library, Favorites, Recent, Challenges, Level, Difficulty tables, Courses, Records, Added from, which holds the Packages, the creators and the sources, and Discover the Registry, whose charts stay out of the library, its levels and searches) with `levelFolders`, `recordFolders` and `chartMusicKey`. Challenges lists the charts whose best record is just short of the next DJ rank or a FULL COMBO, the nearest first (`nearGoalFolder`, `nearGoalOf`). A folder can say something of each of its charts (`chartNotes`, the `note` of a chart entry) and say that it has nothing to list (`emptyLabel`). Favorites and Recent list charts outside the library too: the offer's, and those the host keeps for them (`kept`). A `Library` can now list its own `rootFolders` unsorted and search the whole library from any folder (`searchWholeLibrary`), and when the saved folders are not there `restoreBrowse` opens the same folder where the tree lists it now (`locateLibraryFolder`), as for a dropped folder or a position kept on another skin family's screen, and finds the focused chart where the library lists it, also when the snapshot asks to `locate` it (`locateLibraryEntry`). A folder can be listed while it is read (`loading`, with a loading bar after its entries), keep its own order (`ordered`), and be read in parts: `browseWantsMore` names the next part (`moreId`) as the cursor nears the end of its list.

A `BrowseSnapshot` can carry positions for other key filters in `keyPositions`.

Favorites can list fixed courses independently of their stages. Records includes played trials with a lamp and keeps NO PLAY limited to library charts.

Browse package records by lamp and level and see how many included charts you have played.

Return to the same chart in Records when a result moves it to another lamp folder.

A browse state can retain visible entry keys during a catalog refresh. Sorting, filtering or leaving the folder clears that order.

Add discovery folders and a FolderFilter that limits matches to loaded entries and suspends automatic paging until cleared.

Filter folders by inclusive initial BPM and note count ranges.

Group matches from registered sources and tables after library results and before recent plays. Filter folders by recorded clear lamp and DJ level.

BrowseSnapshot can carry per-folder sort choices between select sessions.

Browse snapshots can retain the folder filter for each saved key mode and view.
