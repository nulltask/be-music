---
'@be-music/app-play': patch
---

A new ffmpeg.wasm core reaches players who already have the earlier one. The core was served from a URL without its version and cached for a year, so a browser could keep the old files after an update; the URL now names the version. The deploy workflow uploads the core to R2 when the bucket lacks it.
