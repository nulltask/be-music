---
'@be-music/app-registry': minor
---

Compute the new fingerprint of a bmson chart, which tells it from a BMS chart judged with other windows, when a release is scanned or a chart file is identified. Stored Releases and Courses keep the old one, and looking up a bmson chart by the new one does not find them, until a moderator computes them again with the new `POST /v0/admin/fingerprints/recompute`. It reads the stored chart files, defaults to a dry run and leaves the published manifests as they are. A bmson chart file identified only for a Course or a table has to be chosen again, since the Registry does not keep it.
