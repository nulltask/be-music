---
'@be-music/player-scene-model': minor
---

`Library.searchSections` lists a text search's results past the library's on the built-in screen, each part under a heading bar (`LibraryFolder.kind` `section`): the matches in the registered sources and difficulty tables, the charts outside the library played lately, then the Be-Music Registry's results, or a bar saying its search runs, failed or found nothing. `buildLibrarySearchSections` builds them from the category sources, which take the Registry's search as `registrySearch`. `browseWantsMore` names the next page of the search as the cursor nears the end of its results, and the results found so far stay when a later page fails.
