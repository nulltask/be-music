---
'@be-music/player-terminal': minor
---

`bms-player` refuses what it does not understand instead of playing without it. An unknown option (`--guage HARD`), a missing value, a value that is not a number or is out of range, and a second chart path are errors now, where they were ignored or read as `NaN` before. Values can be given as `--gauge=HARD`, and `--` ends the options. `--judge-window` and `--audio-offset-ms`, which have had no effect for a while, are still accepted with a warning.
