---
'@be-music/worker-play': minor
---

Store library preferences separately for each account and reject stale updates with a revision check and conditional writes. A deployment can pause their sync with `LIBRARY_PREFERENCES_SYNC=off`, without changing stored revisions or interrupting Options saves.
