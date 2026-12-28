---
'@be-music/app-registry': minor
---

Add difficulty tables: authors list charts by level, with their hashes, links and Registry Releases, plus published Courses, and publish revisions through `/v0/tables` or its pages. Each table is served at `/tables/{slug}/` in the format beatoraja and Be-Music Play read (an HTML page with `<meta name="bmstable">`, `header.json` and `data.json`), and a chart leaves it as soon as its Release is no longer listed. `GET /v0/tables` lists the newest created first, and `GET /v0/tables/:id` answers with CORS `*`, so the player reads a published table from its own origin. The slug is optional, and the ID stands in for it in the URL.

The HTML pages and forms of difficulty tables, `/tables/{slug}/` included, and their place in browsing, search and Studio are hidden until `SHOW_COURSES_AND_TABLES` is set to `true`; the API and the published `header.json` and `data.json` work either way. With them shown, authors manage their tables at `/studio/tables`:

- A table's page for readers (`/difficulty-tables/{slug}`, or its ID in place of the slug) lists the charts by level, links each chart the Registry hosts to its track and to a test play in Be-Music Play, and has a "Register the table" button. Rows in `/difficulty-tables` copy the table's URL to the clipboard.
- The edit page has a field for each chart and Course, reordered by dragging a handle or with the up and down buttons and also editable in bulk as text. It also adds entries from chart files the Registry does not host, at one level, keeping only each file's hashes and chart fingerprint.
