---
'@be-music/app-registry': minor
---

Add drafts and resumable uploads to the Registry. A draft belongs to a Publisher the Account may author for, and its settings are edited against its generation with `If-Match` (the weak form a compressing proxy leaves is accepted). An inventory commit fixes a generation's files and queues its scan. `POST /v0/drafts` starts a draft, as does `POST /v0/registrations`, which the upload page uses, `GET /v0/drafts` lists the drafts, and `DELETE /v0/drafts/{id}` deletes one that was never published. Each draft has upload quotas.

- A file uploads to R2 in fixed 16 MiB parts, three at once, and resumes from the parts already sent. Completing an upload can be tried again when it fails.
- A bundle carries many small files as one stored ZIP and completes each of them at once.
- The browser hashes each file and claims the ones the Registry already holds with `POST /v0/drafts/:id/upload-claims`, proving it has the bytes, so an updated BMS sends only what changed.
- The Registry computes the SHA-256 of bundled files and single-part uploads as they arrive, so the scan reads only the charts among them.
- Filenames may have decomposed characters, such as Japanese names with a separate voicing mark on macOS. The upload page checks each track for conflicting names before it sends files and shows both paths when there is a conflict.
- The upload page opens a ZIP in a worker and reads its file names as the player does, including Japanese names made without UTF-8, as macOS and older Windows archivers make them.
- Uploads send each file's last-modified time (a picked file's own, a ZIP entry's recorded one) with its UTC offset, which dates the files in the release's downloadable ZIPs.
