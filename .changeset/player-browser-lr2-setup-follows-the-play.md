---
'@be-music/player-browser': patch
---

An LR2 play skin now shows the TOTAL the gauge runs on (number 301) from the engine's first frame. It kept the chart's own `#TOTAL`, or 0 on a chart without one, until an option or a volume was changed. On a chart with `#CONDITIONAL` blocks, the ops for long notes and BPM changes (172 / 173 and 176 / 177) now follow the branches the play takes.
