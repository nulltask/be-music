---
'@be-music/chart-source': patch
---

Copying a chart no longer looks at every entry of its `#WAV`, `#BMP`, `#BPM`, `#STOP` and `#TEXT` tables. A chart with 700 keysounds is copied about 20% faster, which also speeds up resolving `#RANDOM` and editing.
