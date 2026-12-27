---
'@be-music/app-registry': minor
---

Publish prepared drafts as Releases and serve them: `POST /v0/drafts/:id/publish` makes a READY draft a public, unlisted or private Release in one guarded D1 batch after checking that its files are in R2, and a draft naming a Distribution publishes its next revision with the chart IDs kept. `POST /v0/releases/:id/yank` takes a Release down. The Distribution and its immutable manifest (with its digest as the ETag), chart resolution by SHA-256, MD5 or fingerprint, public track search and reports (about rights, abuse, impersonation, malware or a broken Release) are new API routes. Published files are served with ranges, HEAD and revalidation, only for the blobs the manifest lists, on a registrable domain of their own when `USER_CONTENT_DOMAIN` is set.
