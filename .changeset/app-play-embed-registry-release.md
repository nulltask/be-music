---
'@be-music/app-play': minor
---

The embed (`/embed/?release=`) previews a Be-Music Registry release as well as a chart archive: it reads the release's manifest from the Registry, picks the profile the browser supports, checks every file against the manifest, and downloads an asset only when a play needs it. A release ID works as a shortcut for the Registry of the player's environment (`/embed/?release=<release ID>`), and a manifest URL must be HTTPS or on the player's origin. `mode`, `chart`, `course` and `courseName` work as they do for an archive, `track` wins when both are given, and the Load button on a phone shows the release's track title.
