---
'@be-music/app-registry': minor
---

Prepare scanned drafts and try them privately: the preparation stores every file as a content-addressed blob, gathers the small assets (1 MiB or less each) into bundles of up to 8 MiB so a play fetches a few bundles instead of a file per keysound, writes a manifest v1 with a `native-original` or pass-through `native-web` profile, and moves the draft to READY. A signed preview link that expires after an hour serves the manifest and its files to Be-Music Play, and the draft page gains Prepare and "Try in Be-Music Play" buttons.
