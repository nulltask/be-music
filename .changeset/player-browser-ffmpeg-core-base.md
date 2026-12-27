---
'@be-music/player-browser': minor
---

A host can choose the folder the ffmpeg.wasm core is loaded from by defining `__BE_MUSIC_FFMPEG_CORE_BASE__` in its bundler, for example to put the core's version in the URL. Without it the core is still loaded from `/ffmpeg-core/`.
