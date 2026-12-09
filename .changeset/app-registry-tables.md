---
'@be-music/app-registry': minor
---

Add difficulty tables: authors list charts by level, with their hashes, links and Registry Releases, plus published Courses, and publish revisions from `/difficulty-tables` or `/v0/tables`. Each table is served at `/tables/{slug}/` in the format beatoraja and Be-Music Play read (an HTML page with `<meta name="bmstable">`, `header.json` and `data.json`), and a chart leaves it as soon as its Release is no longer listed. The edit page also adds entries from chart files the Registry does not host, at one level, keeping only each file's hashes and chart fingerprint.
