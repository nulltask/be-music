---
'@be-music/app-registry': minor
---

Add `GET /v0/discover/new`, the newest public releases as catalog entries with their chart summaries, newest first and paged by cursor, and `GET /v0/discover/starter`, the starter Packages named by `STARTER_PACKAGES`, for a player's Discover the Registry folder. Neither counts against the search rate limit.
