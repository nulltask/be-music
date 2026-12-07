---
'@be-music/app-registry': minor
---

Scan committed drafts: the server computes every file's SHA-256, parses each chart for its MD5, chart fingerprint, encoding, mode and features, and resolves its assets with the player's rules. The scan writes a report and moves the draft to SCANNED or NEEDS_FIX. Scans start after the commit, are swept every minute with a lease, and can be cancelled and retried.
