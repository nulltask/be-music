---
'@be-music/player-skin-sdk': patch
---

Fix the cabinet layout dropping the score graph in a window narrower than about 3:2. `resolveCabinetLayout` gave the graph up when the right-hand column would fall under 300 px, which a 7 KEY play reached at 1472×1054; the column now narrows to 240 px first, so 5, 7 and 9 KEY keep the graph down to 4:3.
