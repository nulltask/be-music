---
'@be-music/chart-parser': patch
---

Read object lines that have another character than a colon after the channel, such as `#00111 0102`. Be-Music dropped them, so some charts of the 1990s had no notes at all. LR2 takes any character there, and Be-Music now does too. The fingerprints of these charts change. A `.bmd` line still needs the colon.
