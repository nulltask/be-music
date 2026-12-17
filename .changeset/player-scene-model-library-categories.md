---
'@be-music/player-scene-model': minor
---

Add `buildLibraryCategories`, which lists a library by category (Library, Favorites, Recent, Level, Difficulty tables, Packages, Creators, Sources, Records and Courses) with `levelFolders`, `recordFolders` and `chartMusicKey`. A `Library` can now list its own `rootFolders` unsorted and search the whole library from any folder (`searchWholeLibrary`), and `restoreBrowse` finds the focused chart where the library lists it when the saved folders are not there or the snapshot asks to `locate` it (`locateLibraryEntry`).
