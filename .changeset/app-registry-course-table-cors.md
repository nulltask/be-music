---
'@be-music/app-registry': patch
---

Answer `GET /v1/courses/:id` and `GET /v1/tables/:id` with CORS `*`, so the player reads published Courses and tables from its own origin, and link "Add to Be-Music Play" from a table's public page.
