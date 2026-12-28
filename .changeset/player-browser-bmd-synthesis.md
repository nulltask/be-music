---
'@be-music/player-browser': minor
---

Play the synthesizer sounds of KaleidBeat `.bmd` charts. A play renders them while the samples decode, with the chart's `#SOUNDFONT` file or with the default font, which it fetches from `/soundfont/` on the host's origin when a chart needs it. With Keep pitch a sound is rendered at the play's tempo instead of being stretched. A synthesized sound cuts only an earlier sound of its slot whose gate lasts as long, so sounds of one slot with gates of different lengths ring together. The BMD stages of a NONSTOP course play their sounds too, each with its own font, and so do the PRACTICE bar auditions and the select screen's preview of a chart without a preview file.
