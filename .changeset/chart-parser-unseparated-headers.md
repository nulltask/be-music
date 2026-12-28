---
'@be-music/chart-parser': patch
---

Damaged object data keeps its other objects in place: every two characters are a slot, and an unusable character, a space included, reads as `0`, as in LR2. Unusable characters took no slot before, and the data ended at the first space.
