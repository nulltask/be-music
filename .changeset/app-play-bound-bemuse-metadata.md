---
'@be-music/app-play': patch
---

Refreshing a Bemuse server now applies a 4 MiB size limit and a 15-second timeout to its metadata and sends no credentials. Oversized indexes no longer trigger a proxy retry or enter the cache. Chart and media downloads keep their separate limits.
