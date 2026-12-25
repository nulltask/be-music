---
'@be-music/player-browser': patch
---

The select screens left everything inside KaleidBeat `#CONDITIONAL` blocks out of a chart's note count, length, BPM range, main BPM, densities, graphs, key mode, judge rank, TOTAL and LN mode. They now count the `#DEFAULT` branches, as the play does. The preview of a chart without `#PREVIEW` and the PRACTICE bar auditions sound them too, and random courses filter on the same values. Blocks inside a `#RANDOM` / `#SWITCH` branch stay out.
