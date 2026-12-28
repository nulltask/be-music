---
'@be-music/app-registry': minor
---

Scan committed drafts: the server computes every file's SHA-256, parses each chart for its MD5, chart fingerprint, encoding, mode and features, and resolves its assets with the player's rules: the sounds the player loads (the file a valid `#EXWAV` names for its slot), the `#PREVIEW` file, the BGA and the header images. The scan writes a report and moves the draft to SCANNED or NEEDS_FIX. The report records its note count algorithm (`be-music-unconditional-v1`), and the release manifest repeats it.

Scans start after the commit, are swept every minute with a lease, run again after a short wait when an attempt fails, and can be cancelled and retried. A running job reports its stage and count in `progress` (`{ stage, done, total }`), which `GET /v0/jobs/:id` returns.
