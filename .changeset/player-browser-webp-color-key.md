---
'@be-music/player-browser': patch
---

An `#EXBMP` colour key reads whether a WebP image has alpha from its header, as it does for a BMP or a PNG. A WebP without alpha was treated as one with alpha, so a key with a non-zero alpha keyed pixels the BMP it was converted from would have kept.
