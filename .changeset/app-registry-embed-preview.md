---
'@be-music/app-registry': minor
---

A track page previews its newest release in Be-Music Play's embed, in an iframe, and offers the iframe code to paste into another page. `GET /v1/releases/{releaseId}/manifest` serves a release's manifest by its ID alone, as the embed's `?release=<release ID>` shortcut reads it; it answers as the manifest's own URL does, 404 for a private or unknown release and 410 for one taken down.
