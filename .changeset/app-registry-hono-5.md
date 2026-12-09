---
'@be-music/app-registry': patch
---

Update hono to 5.0.0. Hono 5 types the query of a request as possibly missing keys, so the search and listing handlers now accept that and still validate every parameter.
