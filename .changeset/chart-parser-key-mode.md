---
'@be-music/chart-parser': minor
---

Read `#4K`, `#6K` and UE-style `#8K` into `bms.keyMode`, also from Be-Music JSON. `#4K` has priority over `#6K`, as in Qwilight. These lines were dropped because their names start with a digit, so a chart written back lost them. The declared keyboard decides the lane mode, whatever lanes are in use.
