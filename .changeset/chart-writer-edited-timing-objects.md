---
'@be-music/chart-writer': patch
---

Changing the value of a BPM, STOP, SCROLL or SPEED object and writing the chart as BMS kept the old value, because the writer took the chart for unchanged. It now compares the values too.
