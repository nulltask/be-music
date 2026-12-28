---
'@be-music/app-registry': minor
---

Add Courses and dan certifications: authors create a Course, list its stages by MD5 or SHA-256, set constraints and trophies, and publish immutable revisions through `/v0/courses` or its pages. Publishing finds each stage's chart fingerprint in the Registry or the Scoreboard and keeps the Scoreboard's course fingerprint. A published Course is searchable by that fingerprint and exports as LR2 `.lr2crs` or beatoraja course JSON. `GET /v0/courses` lists the newest created first, and `GET /v0/courses/:id` answers with CORS `*`, so the player reads a published Course from its own origin.

The pages and forms of Courses, and their place in browsing, search and Studio, are hidden until `SHOW_COURSES_AND_TABLES` is set to `true`; the API works either way. With them shown, authors manage their Courses at `/studio/courses`:

- A Course's page (`/courses/{slug}`, or its ID in place of the slug) lists the stages, links each chart the Registry hosts to its track and to a test play in Be-Music Play, and has a Play button, which opens the course on Be-Music Play's select screen without adding it, and an "Add the course" button. Rows in `/courses` have the same buttons and offer both exports in a Download menu.
- On the edit page the lane options (grade, grade_mirror, grade_random) follow the chosen kind: saving another kind drops them, and saving a dan certification without one adds `grade`. Stages and trophies have a field each, are reordered by dragging a handle or with the up and down buttons, and can also be edited in bulk as text.

A stage can also name a chart the Registry does not host by its file: `POST /v0/chart-identities` and the edit page read the uploaded chart file and keep only its hashes and chart fingerprint, which publishing looks up beside the Registry's charts. The slug is optional, and the ID stands in for it in the URL.
