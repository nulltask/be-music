---
'@be-music/player-scene-model': minor
---

Add `buildLibraryCategories`, which lists a library by category (Library, Favorites, Recent, Level, Difficulty tables, Packages, Creators, Sources, Records and Courses) with `levelFolders`, `recordFolders` and `chartMusicKey`. A `Library` can now list its own `rootFolders` unsorted and search the whole library from any folder (`searchWholeLibrary`), and when the saved folders are not there `restoreBrowse` opens the same folder where the tree lists it now (`locateLibraryFolder`), as for a dropped folder or a position kept on another skin family's screen, and finds the focused chart where the library lists it, also when the snapshot asks to `locate` it (`locateLibraryEntry`).
