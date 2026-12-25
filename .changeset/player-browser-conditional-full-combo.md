---
'@be-music/player-browser': patch
---

Show the full combo at the right moment on charts with `#CONDITIONAL` blocks. The skins' full-combo animation could start after a miss, or before the last note, when the branch taken had more notes than the `#DEFAULT` one, and never started when it had fewer. It now follows the engine's verdict, as the result's lamp does.
