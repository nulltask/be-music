---
'@be-music/app-registry': patch
---

A scan left everything inside KaleidBeat `#CONDITIONAL` blocks out of a chart's note count, length, BPM range, mode and `long-notes` feature. It now counts the `#DEFAULT` branches. A scan report records its note count algorithm, now `be-music-unconditional-v1`, and the manifest repeats it; a draft scanned before this change is published with its old counts under `be-music-unconditional-v0`. A chart without `#CONDITIONAL` keeps the count it had, and published releases keep their recorded values.
