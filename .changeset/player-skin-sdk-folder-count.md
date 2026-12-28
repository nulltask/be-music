---
'@be-music/player-skin-sdk': minor
---

`browseEntryCount` counts the new kinds of folder on the select screen: a folder of folders by its folders (`2 folders`), and a difficulty table or one of its levels, which has the new `count`, by the charts it names and how many of them can be played (`40 charts · 12 playable`, or `12+` while not every chart has been looked up). Its type, `LibraryFolderCount`, is re-exported.

It shows a folder's loading text while the folder is read, and nothing on a folder that is read only once it is opened (a Registry Package, a difficulty table) until it has been. The loading bar listed after a folder's entries and the headings of the search results (`LibraryFolder.kind` `loading` and `section`) show nothing, and `browseEntryBadge` leaves both blank.
