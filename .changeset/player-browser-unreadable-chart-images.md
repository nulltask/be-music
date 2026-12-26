---
'@be-music/player-browser': patch
---

A chart whose `#STAGEFILE`, `#BACKBMP` or `#BANNER` could not be read, such as a song on a Bemuse server that does not serve the images its charts name, did not start on LR2 and beatoraja skins. The play now starts without the image, as on the built-in skins, and a beatoraja skin leaves out a `#CHARFILE` character it cannot read in the same way.
