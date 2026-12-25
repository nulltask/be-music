---
'@be-music/player-browser': patch
---

Sound the select screen's preview and the PRACTICE bar auditions as a play sounds the chart. Both ignored the pitch, length, volume, frequency and balance that `#WAVCMD` and `#EXWAV` give a sound and the volume changes of channels `97` and `98`, left out bmson notes that continue a sample (`c: true`), and played a slice that several notes share once for each of them. They now also fade a cut slice as a play does and apply an LRX note's balance and ramps.

A PRACTICE bar audition of a `.bmd` chart now sounds the chart's synthesized sounds, which were silent there.

When the file `#PREVIEW` or `preview_music` names is missing or cannot be played, the select screen now plays the chart itself instead of staying silent.
