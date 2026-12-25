---
'@be-music/player-engine': minor
---

Judge KaleidBeat foot pedals independently of scratches and FREE ZONE. Bind the pedal through `laneKeys.footPedal.fp` and record the FOOTPEDAL lane mode for replay.

Keep the pedal fixed when applying lane shuffles, MIRROR and DP FLIP. Use seven keys for pedal charts even when their source channels suggest double play.

Take the source chart's path as `recordReplay.chartPath` and compute the replay's fingerprints with it, so that a pedal chart keeps its identity when a `#RANDOM` branch or a battle mode leaves the pedal out.

Keep channel 17 the pedal or the FREE ZONE it is outside the block in every `#CONDITIONAL` branch.
