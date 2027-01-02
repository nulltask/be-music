---
'@be-music/app-registry': minor
---

Tracks, Packages, Courses, difficulty tables, Artists and Teams now have their own picture in link previews, where every page used to show the same one. It gives the title, the publisher with their avatar and a few figures, and for a track the `#STAGEFILE` and `#BANNER` of its charts, for works already published too.

A search of several words now finds the tracks, Packages, Courses and difficulty tables that hold every word, in any order, in the public lists, the API and the search in Studio: `roop colorbar` finds the title `colorbar` by the artist `roop`. The words used to have to follow each other as typed, with the title before the artist.

The track search also reads the charts' `#SUBTITLE`, and the handle and display name of the publisher, so `roop another` finds the ANOTHER chart of a track roop publishes. Subtitles with full-width letters on tracks published before are found in every width once the track is published again.

`GET /v0/discover/new` returns the genre of each release that has one in `genres`, by release ID, so that Be-Music Play can group releases by genre.

`GET /v0/discover/new` now gives the year each release's chart files last changed (`filesModifiedYears`), so players can group new releases by the year they were made.
