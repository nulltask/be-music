---
'@be-music/app-registry': minor
---

Skip the upload of files the Registry already holds: the browser hashes each file and claims it with `POST /v0/drafts/:id/upload-claims`, proving it has the bytes, so an updated BMS sends only what changed. The scan and the preparation read claimed files from the stored blobs.
