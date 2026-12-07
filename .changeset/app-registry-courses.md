---
'@be-music/app-registry': minor
---

Add Courses and dan certifications: authors create a Course, list its stages by MD5 or SHA-256, set constraints and trophies, and publish immutable revisions from `/courses` or `/v1/courses`. Publishing finds each stage's chart fingerprint in the Registry or the Scoreboard and keeps the Scoreboard's course fingerprint, and a published Course is searchable by it, has a public page, and exports as LR2 `.lr2crs` or beatoraja course JSON.
