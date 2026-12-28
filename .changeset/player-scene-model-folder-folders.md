---
'@be-music/player-scene-model': minor
---

Describe more kinds of folder bars with `LibraryFolder`:

- `folders` makes a folder of folders: the select screen lists its folder bars, opens them as it opens a root folder, and restores a browse path through them. One among a library's course folders takes the place of the chart folder of its label.
- `kind` also takes `artist`, `team` and `package`, for a folder that lists the releases of a Registry Artist, Team or Package, so a select screen can tell them apart.
- `count` (`LibraryFolderCount`) says how many charts a folder lists and how many can be played, for a folder that also lists charts the library lacks, as a difficulty table does.
- `descendantCharts` holds every chart below a tree of folders, so that listing and searching a category need not open the folders inside it.
