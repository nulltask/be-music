---
'@be-music/player-browser': patch
---

Fix silent keysounds in a play of a chart with `#CONDITIONAL` blocks: a sample that only a branch other than `#DEFAULT` names was not loaded, so its notes and BGM made no sound when the play took that branch. A play now loads the samples of every branch before it starts, and its download progress counts them.
