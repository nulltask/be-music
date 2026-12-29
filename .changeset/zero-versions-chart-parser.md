---
'@be-music/chart-parser': minor
---

`parseChart` reads only the current Be-Music JSON, `be-music-json/0.0.0`, and refuses a file of another version with an error that names both versions. It no longer reads former key names (`backBmp`, `initBpm`, `volWav`, ...), and no longer moves BMS headers that older files kept in `metadata.extras` into their own fields.
