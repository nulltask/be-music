---
'@be-music/player-browser': patch
---

Fix the select, decide and result screens of an LR2 skin making every sprite and text again on each frame, which filled the memory by some 60 MB a second on a skin with a long bar list. They now keep them from one frame to the next, as the play screen does, and lay a title out again only when it changes.
