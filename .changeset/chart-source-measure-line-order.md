---
'@be-music/chart-source': minor
---

Add `bmsLineOrder` to `BeMusicMeasure` and to the object entries of `bms.controlFlow`: the order of the line that sets the length of a measure, where a `#RANDOM`, `#SWITCH` or `#CONDITIONAL` branch sets it as well. `cloneJSON` keeps it.
