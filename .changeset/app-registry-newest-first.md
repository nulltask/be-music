---
'@be-music/app-registry': patch
---

Lists show the newest created first: the public lists and `GET /v0/artists`, `/v0/teams`, `/v0/tracks`, `/v0/packages`, `/v0/courses` and `/v0/tables` searches, whose cursors now page backwards in time, and the author's own drafts, Packages, Courses and difficulty tables, which were ordered by their last change. Tracks are ordered by when the track was created instead of by its newest release.
