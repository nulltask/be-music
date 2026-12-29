---
'@be-music/app-scoreboard': patch
---

A difficulty table entry follows its chart when the chart's fingerprint changes. Once the Registry had confirmed which chart a file is, the Scoreboard never asked again, so the entry kept pointing to the old chart. It now asks again, at most once a week, while a player's play names another chart for the file. The file still moves only when the Registry names another chart.
