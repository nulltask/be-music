---
'@be-music/app-registry': minor
---

Add Courses and dan certifications: authors create a Course, list its stages by MD5 or SHA-256, set constraints and trophies, and publish immutable revisions from `/courses` or `/v0/courses`. Publishing finds each stage's chart fingerprint in the Registry or the Scoreboard and keeps the Scoreboard's course fingerprint, and a published Course is searchable by it, has a public page, and exports as LR2 `.lr2crs` or beatoraja course JSON. On the edit page the lane options (grade, grade_mirror, grade_random) follow the chosen kind: saving another kind drops them, and saving a dan certification without one adds `grade`. A stage can also name a chart the Registry does not host by its file: `POST /v0/chart-identities` and the edit page read the uploaded chart file and keep only its hashes and chart fingerprint, which publishing looks up beside the Registry's charts.
