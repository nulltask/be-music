---
'@be-music/app-play': patch
---

Fixed a Registry track reachable only by its link showing as unavailable in Recent and Favorites after a reload. The player looked its release up in the track's catalog, which lists public releases only; it now reads the release's manifest when the catalog leaves it out.
