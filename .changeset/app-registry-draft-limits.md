---
'@be-music/app-registry': patch
---

The limits on new drafts now cover every way to start one: the uploader's `POST /v0/registrations` and the update of a published registration count against the per-minute limit, and a draft that was deleted still counts toward the 100 a day. An upload of many folders waits and carries on when it reaches the per-minute limit. The report page's form counts against the report limit as `POST /v0/reports` does.
