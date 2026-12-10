---
'@be-music/app-registry': minor
---

Serve catalogs and moderate Releases: native catalogs of each Artist, Team and Track and Bemuse music server indexes list the latest public Releases, rebuilt through the outbox whenever a Release is published, taken down, held or restored, with cursors bound to one generation. A rights report needs the reporter's contact and holds the Release until a moderator, listed in `MODERATOR_SUBS`, takes it down or dismisses the report from the API or the `/admin` page. The draft page publishes a prepared draft with the visibility in its registration and takes its Release down, and an hourly collection removes R2 objects nothing references.
