---
'@be-music/player-browser': patch
---

Draw the built-in skin's play screen with about a quarter less script time and less than a third of the memory per frame. Its panels, meters, gauge cells, lanes, key beams, notes and mines keep their geometry from one frame to the next and only move, stretch and change colour, where every one of them was taken apart into triangles and uploaded again 60 times a second.
