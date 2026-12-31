---
'@be-music/chart-editor': patch
---

`bms-editor` refuses a measure or a position that is not a whole number instead of storing `null` in the chart, and an unknown command is an error with exit code 1.
