---
'@be-music/worker-play': patch
---

The settings and library choices a guest synced can now reach the account the guest was merged into. `/api/linked-guests/:subject` reads and deletes them, only for a session whose signed claims name that guest.
