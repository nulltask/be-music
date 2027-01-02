---
'@be-music/player-scene-model': minor
---

List the Registry's category first at the root of the built-in select screen and name it Be-Music Registry. Add `chartGroupFolders`, which groups charts by title, artist, genre and BPM, and `LibraryFolder.readWhole`, which has `browseWantsMore` ask for the rest of an open folder wherever its cursor is.

List the charts of the Registry's newest releases that have no record in a folder of their own. The newest releases now come first in Be-Music Registry and the Packages after the host's views, and `LibraryCategorySources.explore.events` lists a folder of events last.

A search of several words that no chart holds as typed now finds the charts that hold every word, in any order and in different fields: `roop colorbar` finds the title `colorbar` by the artist `roop`. The whole text used to have to be in one field.

The search also reads a chart's sub-artist: `#SUBARTIST`, else `#MAKER`, or a bmson chart's `subartists`.
