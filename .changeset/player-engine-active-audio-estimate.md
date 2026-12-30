---
'@be-music/player-engine': patch
---

The active-audio diagnostics of an AUTO play no longer count invisible notes or sounds past a negative-BPM reversal, and count two sounds of one `.bmd` slot whose gates last different times as two.
