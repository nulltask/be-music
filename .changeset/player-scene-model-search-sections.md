---
'@be-music/player-scene-model': minor
---

`Library.searchSections` lists a text search's results past the library's on the built-in screen: under a heading bar (`LibraryFolder.kind` `section`), the charts outside the library played lately, then the Be-Music Registry's results, or a bar saying its search runs, failed or found nothing. `buildLibrarySearchSections` builds them from the category sources, which take the Registry's search as `registrySearch`.

Return the active search’s next page key from `browseWantsMore` and retain completed rows when later pages fail.
