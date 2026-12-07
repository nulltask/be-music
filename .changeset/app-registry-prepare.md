---
'@be-music/app-registry': minor
---

Prepare scanned drafts and try them privately: the preparation stores every file as a content-addressed blob, writes a manifest v1 with a `native-original` or pass-through `native-web` profile, and moves the draft to READY. A signed preview link that expires after an hour serves the manifest and its files to Be-Music Play, and the draft page gains Prepare and "Try in Be-Music Play" buttons.
