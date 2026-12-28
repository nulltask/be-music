---
'@be-music/app-registry': minor
---

Add `GET /v0/discover/new`, the newest public releases as catalog entries with their chart summaries and publication years, and `GET /v0/discover/packages`, the public Packages with their catalogs, for a player's Discover the Registry folder. Packages whose IDs `DISCOVERY_EVENT_PACKAGES` lists are flagged as events. Both list the newest first, are paged by cursor, and do not count against the search rate limit.

Every page carries a `snapshotId`, which a client sends back with the cursor. A cursor is bound to the list's generation, and one from an older generation answers HTTP 409.
