---
'@be-music/app-registry': minor
---

Authors can archive a registration, such as one made by mistake, from its page, to take it out of Studio's track list, a Package's drafts in progress and the Dashboard's totals. Nothing is deleted and a published release stays public. The list offers to undo it at once, and **Archived registrations** (`/studio/archived`) restores it later. The API has `PUT` / `DELETE /v0/drafts/:id/archive` and `GET /v0/drafts?archived=true`.
