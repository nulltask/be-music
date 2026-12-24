---
'@be-music/app-play': minor
---

A `?release=<manifest URL>` link loads a Be-Music Registry release: the player validates its manifest, picks the first profile it supports (it decodes a short Ogg Opus sound to learn whether the browser plays the Opus profile), fetches each bundle of small files once and cuts its slices from it, and checks every file's size and SHA-256 (and each chart's MD5) before using it. A chart whose chart fingerprint differs from the manifest's is logged. While a play loads, Now Loading moves with the bytes of the release's bundles, images and videos as they download. A release's files are always asked from the Registry first, never through the player's proxy because one request failed earlier.

Match a downloaded chart by its issuer, release and chart IDs so a shared folder suffix cannot hide another edition. Reject a missing chart ID on a play link and conflicting manifest or catalog details when restoring history.
Refuse to download release assets when the manifest denies web playback. Reject invalid catalog and subscription targets before sending a request.

Validate release, asset and preview URLs before requesting them. Refresh download locations when catalogs change and retry a temporary server outage once through another membership with the same issuer, release and chart. Never retry an access denial or withdrawal through another route.
