---
'@be-music/chart-model': patch
---

Pair `#LNOBJ` objects in a row as LR2 does: one with no note to end is an ordinary note, and the next one ends it as a long note. It used to stay a tap, and so did every one after it.

Stop an `#LNOBJ` object from ending a note that lies before a `5x` / `6x` long note of the same lane, which laid one long note over the other. The note stays a tap, as in beatoraja.
