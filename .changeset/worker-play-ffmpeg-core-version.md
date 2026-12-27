---
'@be-music/worker-play': patch
---

Serve each version of the ffmpeg.wasm core from its own path, `/ffmpeg-core/<version>/`, so an update is never answered from a cache of the earlier core. The earlier paths still answer for pages opened before the update.
