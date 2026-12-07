---
'@be-music/app-play': minor
---

A `?release=<manifest URL>` link loads a Be-Music Registry release: the player validates its manifest, picks the profile it supports, reads bundle slices by range, and checks every file's size and SHA-256 (and each chart's MD5) before using it. A chart whose chart fingerprint differs from the manifest's is logged.
