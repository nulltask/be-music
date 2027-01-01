---
'@be-music/player-browser': patch
---

An outro made of several background sounds no longer stops partway on the built-in and LR2 skins. The play faded out 8 beats after the last note, so the sounds that started later never played. It now waits until the last background sound starts, as LR2 does. ESC after the last note still goes straight to the result. beatoraja skins keep the end time of beatoraja.
