---
'@be-music/app-registry': patch
---

Searching Artists or Teams for more than 48 bytes of text (17 Japanese characters) answered with an error, on the Artists page and in `/v0/artists` and `/v0/teams`. A search of any accepted length now finds the names that contain it.
