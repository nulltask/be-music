---
'@be-music/app-play': patch
---

An offline settings reset could remain unsynced after a reload. Be-Music Play now retries the reset on reconnect, preserves subsequent edits, and discards queued saves superseded by another tab's reset.
