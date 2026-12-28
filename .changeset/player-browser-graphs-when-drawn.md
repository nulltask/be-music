---
'@be-music/player-browser': patch
---

The beatoraja decide and result screens no longer resolve the chart and work out its BPM graph, notes per second, judge graphs and main BPM for a skin that draws none of them. Each is now worked out the first time the skin asks for it, which shortens the first frame of both screens and the loading of a result skin.
