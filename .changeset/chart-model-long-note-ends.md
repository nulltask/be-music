---
'@be-music/chart-model': patch
---

Fixes two long notes that ended wrongly:

- A long note of a bmson or LRX chart that ends on the pulse of a STOP could end after the STOP, on a triplet grid or with uneven bar lines, so its release was due late by the whole STOP. It now ends before the STOP, as in BMS charts and in beatoraja. Chart fingerprints do not change.
- In a BMS chart with several lines at one place, a note added there in an editor stopped the `#LNOBJ` end on the last of those lines from ending its long note, although that note itself was not played.
