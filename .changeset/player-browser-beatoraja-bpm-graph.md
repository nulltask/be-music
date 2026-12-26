---
'@be-music/player-browser': patch
---

Fix the BPM graph (`bpmgraph`) of beatoraja skins, and of LR2 CSV skins written for beatoraja, leaving `#SCROLL` out. The select, decide, play and result screens now plot BPM × SCROLL, as beatoraja's `SkinBPMGraph` does, and after scroll ADD or SOFTLANDING the play and result graphs show the SCROLL values the play drew.

The graph also runs to a second past the chart's last object, BGM and BGA included, a STOP reads 0 until the next timeline instead of until it ends, and a chart without judged notes has none.
