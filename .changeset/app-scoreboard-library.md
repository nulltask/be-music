---
'@be-music/app-scoreboard': minor
---

Add `/api/v0/library/subscriptions`: the signed-in account's Be-Music Registry subscriptions, charts included, read and changed through the Registry's `RegistryLibrary` service binding. A subscription is answered with its current revision, and conditional changes are forwarded to the Registry.

Add `GET /api/v0/library/contains?type=&id=`, which says why a target is in the signed-in account's Registry library.
