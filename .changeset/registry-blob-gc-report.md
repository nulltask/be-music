---
'@be-music/app-registry': minor
---

Add moderator-only storage tools. `GET /v0/admin/gc/report` estimates the number and size of unreferenced blobs and ZIP indexes without deleting anything, following draft claims, undelivered originals, ZIP members and bundle references across revisions. `POST /v0/admin/storage/migrate` replaces ZIPs stored whole, and standalone copies of files that a bundle also holds, with an index or a reference to the bundle. It verifies the original and reconstructed bytes, defaults to a dry run and requires paused intake to apply changes.
