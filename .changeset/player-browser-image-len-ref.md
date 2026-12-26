---
'@be-music/player-browser': patch
---

Fix the clear lamp of beatoraja skins whose lamps have several cells each, such as ModernChic's result screen, which showed FAILED for a CLEAR and did not animate. As in beatoraja, the `len` of an `image[]` now splits its cells into groups, its `ref` picks one, and the cells inside it animate. Without a `len` above 1, or inside an `imageset[]`, the image ignores its own `ref` and animates every cell.
