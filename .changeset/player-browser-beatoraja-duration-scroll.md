---
'@be-music/player-browser': patch
---

Fix the white and green numbers of beatoraja skins:

- They stayed the same through `#SCROLL` and `#SPEED` changes. They now follow the scroll the notes move at, so the scroll modifier counts too, and `#SPEED` does not while Visual CONSTANT is on.
- The "lane cover on" numbers (1312, 1313 and their main, lowest and highest BPM variants) jumped when SUDDEN+ was switched off. As in beatoraja, they keep showing the time under the cover the player set, on or off.
