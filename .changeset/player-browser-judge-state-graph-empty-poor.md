---
'@be-music/player-browser': patch
---

Fix the judge-state graph of a beatoraja skin (`judgegraph[]` type 1) on an empty POOR (空POOR), which turned a note not judged yet into a POOR. An empty POOR takes no note, so it now leaves the graph as it was, as in beatoraja. The graph rebuilt after a seek leaves empty POORs out too.
