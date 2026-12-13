---
'@be-music/app-registry': minor
---

Add a moderator-only storage report at `GET /v0/admin/gc/report`. It estimates the number and size of unreferenced blobs and ZIP indexes without deleting anything. It follows draft claims, undelivered originals, ZIP members and bundle references across revisions.
