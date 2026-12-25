---
'@be-music/app-registry': patch
---

A scan left everything inside KaleidBeat `#CONDITIONAL` blocks out of a chart's note count, length, BPM range, mode and `long-notes` feature. It now counts the `#DEFAULT` branches. New manifests name the note count algorithm `be-music-unconditional-v1`; a chart without `#CONDITIONAL` keeps the count it had, and published releases keep their recorded values.
