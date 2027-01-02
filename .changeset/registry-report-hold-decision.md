---
'@be-music/app-registry': minor
---

A rights report no longer stops a track's distribution on receipt. Moderators read the report on the admin page and choose whether to hold the distribution, take the track down or dismiss the report. Any kind of report can lead to a hold, which ends when the report is dismissed; `POST /v0/admin/reports/:id/decision` takes `hold` for it. Releases that earlier reports put on hold stay so until a moderator decides.
