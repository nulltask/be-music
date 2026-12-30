---
'@be-music/player-engine': patch
---

Stop the gauge ticks of HCNs and HLNs at a negative-BPM reversal. A live play and its playback went on gaining or draining the gauge past the reversal, up to a full or an empty gauge, while re-judging the replay stopped there, as misses and mines do.
