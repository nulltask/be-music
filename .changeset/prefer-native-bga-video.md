---
'@be-music/player-browser': patch
---

Play a browser-native BGA video (`.mp4`, `.webm`, `.m4v`) when a chart names a container the browser cannot play (`.mpg`, `.wmv`, `.avi`, ...) and a file of the same name in a native container sits beside it, so the video starts without an ffmpeg.wasm transcode. A chart that names a native container, or a pack with no native copy, plays the declared file as before.
