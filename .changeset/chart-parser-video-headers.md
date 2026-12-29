---
'@be-music/chart-parser': minor
---

Read `#VIDEOf/s`, `#VIDEODLY`, `#VIDEOCOLORS` and `#MOVIE` into fields of their own (`bms.videoFPS`, `videoDelay`, `videoColors` and `movie`). They were kept as unknown headers in `metadata.extras`. A number that is not valid is ignored.
