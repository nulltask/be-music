---
'@be-music/player-browser': patch
---

Playing back a two-player replay of a chart with `#CONDITIONAL` blocks now gives each player the branches they took. Both played the same branches before, so a replay whose players took different ones showed one of them the wrong notes and result.

On a beatoraja skin, the 2P end-of-notes timer (144) follows the last note of the 2P player's own branches. It followed the 1P player's.
