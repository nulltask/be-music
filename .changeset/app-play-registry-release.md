---
'@be-music/app-play': minor
---

A `?release=<manifest URL>` link loads a Be-Music Registry release: the player validates its manifest, picks the first profile it supports (it decodes a short Ogg Opus sound to learn whether the browser plays the Opus profile), fetches each bundle of small files once and cuts its slices from it, and checks every file's size and SHA-256 (and each chart's MD5) before using it. A chart whose chart fingerprint differs from the manifest's is logged. While a play loads, Now Loading moves with the bytes of the release's bundles, images and videos as they download. A release's files are always asked from the Registry first, never through the player's proxy because one request failed earlier.
