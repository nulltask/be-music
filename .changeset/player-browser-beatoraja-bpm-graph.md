---
'@be-music/player-browser': patch
---

Fix the BPM graph (`bpmgraph`) of beatoraja skins leaving `#SCROLL` out. The select, decide, play and result screens now plot BPM × SCROLL, as beatoraja's `SkinBPMGraph` does, and so do LR2 CSV skins written for beatoraja. The graph runs to a second past the chart's last object, BGM and BGA included, a STOP reads 0 until the next timeline, and a chart without judged notes has none.

The play and result graphs follow the scroll modifier. After ADD or SOFTLANDING they show the SCROLL values the play drew. After REMOVE the result's graph is flat, also after a replay that recorded REMOVE, a practice play and a course stage, where it showed the chart's BPM changes.
