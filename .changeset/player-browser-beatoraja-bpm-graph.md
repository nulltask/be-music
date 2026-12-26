---
'@be-music/player-browser': patch
---

Fix the BPM graph (`bpmgraph`) of beatoraja decide and result skins, which showed a white polyline of the raw BPM over the measures. The select, decide, play and result screens now draw one graph, as beatoraja's `SkinBPMGraph` does: BPM × SCROLL over the chart's time, on a log scale around the main BPM, each value in its colour.

The graph also changes on the select and play screens: `#SCROLL` shows in it, it runs to a second past the chart's last object, a STOP reads 0 until the next timeline, and a chart without judged notes has none. After scroll ADD or SOFTLANDING the play and result graphs show the SCROLL values the play drew.
