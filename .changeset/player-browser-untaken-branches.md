---
'@be-music/player-browser': patch
---

Measure a chart with `#CONDITIONAL` blocks without the branches the play is not in. The notes and sounds of every branch counted, so the main BPM and the hi-speed fixed to it, the BPM graph's main BPM and length, and the loudness normalization could differ from the same chart written without the blocks. A PRACTICE play of picked bars now loads every sound of a chart whose branches change the tempo: a long sound from before the bars could stay silent where a branch sped the chart up.
