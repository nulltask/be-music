---
'@be-music/player-browser': patch
---

The select screens left everything inside KaleidBeat `#CONDITIONAL` blocks out of a chart's note count, length, BPM range, main BPM, densities, graphs and key mode. They now count the `#DEFAULT` branches, as the play does. Random courses filter on the same values. Blocks inside a `#RANDOM` / `#SWITCH` branch stay out.
