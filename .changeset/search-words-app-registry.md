---
'@be-music/app-registry': patch
---

A search of several words now finds the tracks, Packages, Courses and difficulty tables that hold every word, in any order, in the public lists, the API and the search in Studio: `roop colorbar` finds the title `colorbar` by the artist `roop`. The words used to have to follow each other as typed, with the title before the artist.

The track search also reads the charts' `#SUBTITLE`, and the handle and display name of the publisher, so `roop another` finds the ANOTHER chart of a track roop publishes. Subtitles with full-width letters on tracks published before are found in every width once the track is published again.
