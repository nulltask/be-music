---
'@be-music/chart-model': patch
---

A line inside nested `#IF` blocks, or after an `#IF` whose `#ENDIF` is missing, plays by the innermost open `#IF` alone, as in LR2 and beatoraja. The `#IF` blocks around it had to be taken too. The fingerprint of a chart with such blocks changes.
