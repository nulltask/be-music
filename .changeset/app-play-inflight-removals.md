---
'@be-music/app-play': patch
---

Removing a library source or favorite while its addition was still syncing could leave it registered after a connection failure. Be-Music Play now remembers the accepted addition and retries the removal after reconnecting.
