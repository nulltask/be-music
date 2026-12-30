---
'@be-music/player-terminal': patch
---

List the charts of a folder without starting a worker thread for the sorting: that worker lacked a function and failed on every start, after which the list was made on the main thread anyway.
