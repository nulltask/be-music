---
'@be-music/chart-parser': patch
---

Read `#4K` / `#6K` into `bms.keyMode`. These lines were dropped because their names start with a digit, so a chart written back lost them. The lanes in use still decide the lane mode.
