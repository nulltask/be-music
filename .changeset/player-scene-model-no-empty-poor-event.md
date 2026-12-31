---
'@be-music/player-scene-model': minor
---

The `empty-poor` play event is gone, and `playEventFromUICommand` answers `note-passed` alone: the engine publishes a judgment for every empty POOR and miss, which already samples the gauge graph, so a miss was sampled twice in a live play and once after a seek.
