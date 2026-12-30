---
'@be-music/chart-audio-renderer': patch
---

A rendered chart picks the same sound files as the browser player: when `kick.wav` is missing, `kick.opus` comes before `kick.mp3`, a file that does not decode is passed over for the next one that does, and letter case never matters.
