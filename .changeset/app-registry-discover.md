---
'@be-music/app-registry': minor
---

Add `GET /v0/discover/new`, the newest public releases as catalog entries with their chart summaries, newest first and paged by cursor, and `GET /v0/discover/packages`, the public Packages with their catalogs, newest first and paged by cursor, for a player's Discover the Registry folder. Neither counts against the search rate limit.

Public discovery returns publication years, reviewed starter charts pinned to a release manifest, and event flags for configured public packages.

Bind discovery cursors to the current list generation and reject stale pages with HTTP 409.
