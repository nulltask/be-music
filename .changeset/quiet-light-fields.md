---
'@be-music/player-browser': patch
---

The built-in skin draws its particle world, hit bursts and HUD frames with about half the memory per frame it used to take, so the browser stops for garbage collection less often during play and on the select screen. What it draws is unchanged.
