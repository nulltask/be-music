---
'@be-music/player-engine': patch
---

A seek on a chart with KaleidBeat `#CONDITIONAL` blocks no longer starts the sounds of branches that were not taken. The seek started every background sound still ringing at its target, whichever branch it was in, and AUTO play did the same with the notes' keysounds. The sounds now start once the judge has taken the branches of the blocks up to the target, and only those of the branches in play do; in a two-player play the background sounds follow the 1P player's. Charts without `#CONDITIONAL` are unchanged.
