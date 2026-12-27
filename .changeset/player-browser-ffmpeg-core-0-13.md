---
'@be-music/player-browser': patch
---

Update ffmpeg.wasm to 0.13.0, which transcodes BGA videos with FFmpeg 9 instead of 5. The core no longer accepts a compiled module, so the decode worker loads the wasm from its URL. A host that serves the core itself has to serve `@ffmpeg/core` 0.13.0.
