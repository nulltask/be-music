---
'@be-music/app-registry': minor
---

Tracks can now be listed by when they were made, newest or oldest first, so works made years ago line up in the order they were made even when they are all uploaded on one day. The track list and the pages of Artists and Teams offer these orders, and a track's page shows the date beside its publication date.

The date is when the chart files were last changed, as the upload recorded it. It is filled in for tracks already published, and a track without one is listed by its publication date. The API returns it as `filesModifiedAt` and takes `sort=modified` or `sort=modified-asc` on `GET /v0/tracks`.
