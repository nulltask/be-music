---
'@be-music/player-scene-model': minor
---

`BrowseSort` has three sorts by the Be-Music Scoreboard's records, `RIVAL_DIFF`, `RANK` and `CLEAR_RATE` (`SCOREBOARD_SORTS`, `isScoreboardSort`, `SCOREBOARD_SORT_LIMIT`). The host gives a folder's order through `Library.folderOrder`, keyed by `libraryFolderKey` and applied by `sortEntriesByKeys`; until then the library's order stays. `SORT_CYCLE` keeps LR2's four.
