---
'@be-music/app-registry': patch
---

Pages on other origins, Be-Music Play among them, can now tell why the Registry refused a public read. The errors and rate limits of Discover, Courses, difficulty tables, Packages, previews, Bemuse catalogs and release files came without CORS headers, so a browser reported a network failure for a release taken down, a list that had changed or a preview that had expired. Every read that needs no sign-in now carries the headers whatever it answers, `/v0/artists`, `/v0/teams`, `/v0/packages/:id` and `/v0/distributions/:id` included, and an answer meant for a signed-in author alone never does.
