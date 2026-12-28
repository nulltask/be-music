---
'@be-music/app-play': patch
---

Editing library sources in two browsers could restore removed URLs or discard new ones, and removing a source while its addition was still syncing could leave it registered after a connection failure. Be-Music Play now merges edits to external catalogs, manifests, Bemuse servers and difficulty tables by URL, and retries offline changes, removals included, on reconnect.

The library source settings show when changes are waiting to sync with your account. The notice clears after a successful retry.
