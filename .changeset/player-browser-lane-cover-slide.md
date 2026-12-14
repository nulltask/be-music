---
'@be-music/player-browser': patch
---

SUDDEN+, HIDDEN+ and the LIFT no longer jump on screen when moved or switched during play: they slide to the new height over 100 ms. The play state, the judgment and the replay still take the new height at once, and the display-area readouts show the numbers of the new setting while their box follows the sliding edge.
