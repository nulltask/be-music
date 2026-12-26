---
'@be-music/player-engine': patch
---

The background sounds at the very start of a chart now play when they are in a KaleidBeat `#CONDITIONAL` block, in AUTO and manual play. The first tick queued the background sounds before the judge had taken the block's branch, so a sound at 0 s was passed over in either branch; the same could happen to the first sounds of a later block after a stall of about half a second. On a chart with `#CONDITIONAL` blocks the background sounds are now queued after the judge has taken the branches of the tick. The branches taken do not change, and neither do charts without `#CONDITIONAL`.
