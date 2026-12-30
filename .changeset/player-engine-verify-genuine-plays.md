---
'@be-music/player-engine': patch
---

Stop `verifyReplayChart` from calling genuine plays a chart mismatch. Three kinds were: a play that removed the mines of a chart with `#CONDITIONAL` branches or those LR2's ADD MINES had added, a play of a branch with an object a long note played before the block could have ended at, and a two-player play of a chart for one player, which is now left `unchecked` (`assisted`) like the other options that build another chart.
