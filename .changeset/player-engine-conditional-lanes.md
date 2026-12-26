---
'@be-music/player-engine': patch
---

Fix charts with `#CONDITIONAL` branches that did not start under LR2 S-RANDOM, SCATTER or CONVERGE. The options gave the notes of every branch their own lane, so they refused a chart whose branches together had more notes at one time than there are lanes. Notes that no play shows together now share a lane in such a chart. A chart that started before keeps its lanes for the same seed.
