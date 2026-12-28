---
'@be-music/app-registry': minor
---

Publish prepared drafts as Releases and serve them: `POST /v0/drafts/:id/publish` makes a READY draft a public, unlisted or private Release in one guarded D1 batch after checking that its files are in R2, and `POST /v0/releases/:id/yank` takes a Release down. An update publishes the next revision of its Distribution with the chart IDs kept: a chart that keeps its path keeps its ID, and the other charts are matched by their bytes.

New API routes serve the Distribution and its immutable manifest (with its digest as the ETag), chart resolution by SHA-256, MD5 or fingerprint, and public track search, which lists the newest published first.

Published files are served with ranges, HEAD and revalidation, only for the blobs the manifest lists, on a registrable domain of their own when `USER_CONTENT_DOMAIN` is set. Every answer of that host and of a draft's preview, errors, redirects and preflights included, carries `X-Content-Type-Options: nosniff` and the `sandbox` Content-Security-Policy.
