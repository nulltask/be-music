---
'@be-music/app-registry': minor
---

Add difficulty tables: authors list charts by level, with their hashes, links and Registry Releases, plus published Courses, and publish revisions from `/tables` or `/v1/tables`. Each table is served at `/tables/{slug}/` in the format beatoraja and Be-Music Play read (an HTML page with `<meta name="bmstable">`, `header.json` and `data.json`), and a chart leaves it as soon as its Release is no longer listed.
