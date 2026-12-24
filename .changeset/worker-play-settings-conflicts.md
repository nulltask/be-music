---
'@be-music/worker-play': patch
---

Reject stale account settings writes that include the last synchronized timestamp so Play can retry concurrent edits.
