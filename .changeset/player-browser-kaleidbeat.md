---
'@be-music/player-browser': minor
---

Accept `.bmc` and `.bmd` chart files, draw KaleidBeat's potion and dummy objects and HLN long notes, and turn on CONSTANT, the BPM-change warning and the invisible-note overlay for a chart that declares `#OPTION CONSTANT`, `FORECAST` or `DISPLAYINVISIBLE`. A chart's `CONSTANT` keeps the white number the chart starts with as its visible time, as KaleidBeat does.

Use the declared display BPM for the main BPM and range on beatoraja selection screens.

Resolve missing audio and images for a difficulty patch against the unique chart named by `#TARGETHASH` or `info.target_hash` in the same dropped source.
