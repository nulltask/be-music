---
'@be-music/skin-beatoraja': minor
---

Add a reader for POMYU character files (`.chp`): `parsePomyuChara`, `compilePomyuChara`, `samplePomyuCharaSegment` and the `resolvePomyuChara*` helpers that bind motions to the play timers and pick the `pmchara[]` entries a chart's character replaces. The file is read as beatoraja's `PomyuCharaLoader` reads it.
