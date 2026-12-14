---
'@be-music/player-browser': minor
---

Display area info now shows AC's numbers in AC's layout: white numbers on 0–999 and green numbers rounded up, in a framed box on each cover with the white number and `NOTES-TIME` side by side. The built-in skins draw it in their own typeface and frame, with fixed-width figures. HIDDEN+ and LIFT each get a box when both are on, and the beatoraja family's green number no longer reads too high with a LIFT on. A play reports LIFT changes through `onLiftChange` (`PlaySceneEvents.lift`) so a host can keep them.
