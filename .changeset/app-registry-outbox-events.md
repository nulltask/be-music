---
'@be-music/app-registry': patch
---

Keep an outbox event of a type the Registry does not know, or one that names nothing to build again, and set it aside as failed after the last attempt; it was marked as done without any catalog being built. The events and the catalogs each has built again are now one table, which both the writers and the reader use.
