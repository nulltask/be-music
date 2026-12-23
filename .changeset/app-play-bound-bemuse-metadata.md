---
'@be-music/app-play': patch
---

Refreshing a Bemuse server now applies the same 4 MiB size limit, 15-second timeout and credential restrictions as registering an external catalog. Oversized indexes no longer trigger a proxy retry or enter the cache. Chart and media downloads keep their separate limits.
