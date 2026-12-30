---
'@be-music/player-engine': patch
---

Leave a note a tap when ADD LN, ADD CN, ADD HCN or ADD ALL would end its long note no later than it starts, which a `#STOP` that takes time back can cause. Such a note was judged as a tap and drawn as a long note, and its replay drew a tap.
