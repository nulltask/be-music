---
'@be-music/chart-writer': patch
---

Writing a chart that was read from a file takes about 40% less time as BMS and 10% less as bmson: its fields are compared with those of the preserved text without a list of keys for each object, and an object line whose objects do not share a cell is written directly.
