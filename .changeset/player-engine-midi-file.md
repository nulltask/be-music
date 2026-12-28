---
'@be-music/player-engine': minor
---

Add `AudioSession.backgroundSounds`: sounds a session plays beside the chart's own, each from a given second of the chart. The engine starts, pauses and seeks them with the background sounds; judgments, the end of the chart and replays do not depend on them. A stitched NONSTOP course lists each stage's `#MIDIFILE` in `NonstopStitchStage.midiFile`, and `assetPath` receives the new kind `midi` for it.
