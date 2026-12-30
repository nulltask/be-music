---
'@be-music/player-engine': patch
---

Read the replay of a SOFTLANDING or scroll ADD play whose chart has a `#STOP` that takes time back. Such a STOP (zero, negative or undefined) can put a drawn speed at an earlier time than the one before it, and the reader refused the replay the play had just recorded with "expected points in time order".
