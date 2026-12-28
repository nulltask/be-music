---
'@be-music/app-registry': minor
---

Serve catalogs of public Releases: native catalogs of each Artist, Team and Track and Bemuse music server indexes list the latest public Releases, rebuilt through the outbox whenever a Release is published, taken down, held or restored, or its visibility changes.

- Each native entry summarizes its playable charts, with note counts, durations, BPM and difficulty, so a client lists them without opening every release manifest. A chart's summary also gives the capabilities its playback requires and direct links to its authored audio preview and banner.
- Cursors are bound to one generation of a catalog. A reader who is paging through one has an hour from when a newer generation replaced it, and then gets `catalog-changed`.

Moderate Releases: each release on a track page links a report form, and `POST /v0/reports` takes the same reports, about rights, abuse, impersonation, malware or a broken Release. A rights report needs the name of the rights holder or their agent, a contact, the work and the basis of the right, and holds the Release until a moderator, listed in `MODERATOR_SUBS`, takes it down or dismisses the report from the API or the `/admin` page.

An hourly collection removes release manifests, catalog snapshots and preparations that nothing references.
