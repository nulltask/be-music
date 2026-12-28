---
'@be-music/player-engine': patch
---

Splitting a NONSTOP replay into its stages takes about half the time, and finding the stage of each note about a third less: a note or an input is rewritten only where its stage changes it, and notes are matched by their time instead of by a text made for each of them.
