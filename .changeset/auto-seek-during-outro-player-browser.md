---
'@be-music/player-browser': patch
---

Fix an AUTO play that never reached the result when it was sought during its outro to the chart's end or past it, with ← from deep in a long outro or with →: the time ran on and the play did not end. The engine reports a held chart settled once, so the play now starts its outro over from the second sought.
