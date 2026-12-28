---
'@be-music/player-browser': patch
---

Draw the built-in skin with less script time and far less memory per frame, so the browser stops for garbage collection less often during play and on the select screen. Its particle world and hit bursts reuse their memory. The play screen's panels, HUD frames, meters, gauge cells, lanes, key beams, notes and mines keep their geometry from one frame to the next and only move, stretch and change colour, where every one of them was taken apart into triangles and uploaded again 60 times a second. What it draws is unchanged.
