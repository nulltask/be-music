---
'@be-music/app-scoreboard': patch
---

Update hono to 5.0.0. hono-openapi 1.5.0 imports `checkOptionalParameter`, which Hono 5 removed, so a patch replaces it with a local copy until an upstream release supports Hono 5 (rhinobase/hono-openapi#335).
