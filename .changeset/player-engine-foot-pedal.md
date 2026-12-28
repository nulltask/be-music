---
'@be-music/player-engine': minor
---

Judge KaleidBeat foot pedals independently of scratches and FREE ZONEs. `laneKeys.footPedal.fp` binds the pedal, and a replay records the FOOTPEDAL lane mode.

- The pedal stays in place under lane shuffles, MIRROR and DP FLIP, and a pedal chart plays on seven keys even when its source channels suggest double play.
- `recordReplay.chartPath` takes the source chart's path, and the replay's fingerprints are computed with it, so that a pedal chart keeps its identity when a `#RANDOM` branch or a battle mode leaves the pedal out.
- Channel 17 is the pedal or the FREE ZONE it is outside the block in every `#CONDITIONAL` branch.
- A course counts the pedal's notes in a stage the run never reached, and channel 26 stays the pedal in a NONSTOP course that is stitched as bmson.
