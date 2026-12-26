---
'@be-music/chart-parser': patch
---

A `#BASE 62` chart read back from Be-Music JSON played the wrong sounds inside `#RANDOM` and `#SWITCH`, as the lowercase ids there were turned into uppercase. They keep their case now.
