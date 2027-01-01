---
'@be-music/app-registry': minor
---

A publisher can change whether a published track may be downloaded and delivered through Bemuse, without publishing a new revision. Ending a use stops new downloads or delivery at once. Adding one prepares the ZIP or the Bemuse export first, and the track stays available as it was until that is done. The page says why web playback and conversion cannot change this way, and every change is recorded with the version of the terms it was made under. `GET /v0/releases/:id/manifest` now returns the manifest the release is served with today, where it used to return the one it was published with.
