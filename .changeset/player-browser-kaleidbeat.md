---
'@be-music/player-browser': minor
---

Accept `.bmc` and `.bmd` chart files, and follow KaleidBeat's extensions for a chart's notes, options, images and sounds:

- Potions, dummy objects and HLN long notes are drawn. A dummy note, long note, mine or potion is never judged, so every skin draws it at 40% opacity. An HLN counts once, not twice, in a course chart's song information and in beatoraja skins' note density.
- LR2 skins draw each long note with its CN, HCN or HLN images and the body image for its state, falling back part by part to the LN images, and draw potions with `#SRC_POTION`. beatoraja skins draw potions with the note set's `potion` image. A skin without a potion image, the built-in skins included, draws a potion as its mine in inverted colours.
- CONSTANT, the BPM-change warning and the invisible-note overlay are turned on for a chart that declares `#OPTION CONSTANT`, `FORECAST` or `DISPLAYINVISIBLE`. A chart's `CONSTANT` keeps the white number the chart starts with as its visible time, as KaleidBeat does.
- A chart's `#LOADINGFILE` shows while the play loads and its `#READYFILE` from READY on, in the place where LR2 and beatoraja play skins draw the chart's `#STAGEFILE`. A chart without one shows its `#STAGEFILE`.
- A chart's `#DECIDEFILE` plays on the decide screen, its `#PLAYSTOPFILE` when the play fails, and its result sounds on a single play's result screen (`#RESULTFIRSTFILE` on the chart's first play, given as the result scene's new `firstPlay` option). They replace the theme's sounds, or play with them under `#SONGSOUNDMODE MIX`. A file that cannot be read leaves the theme's sound in its place.
- `#MAKER` shows as the sub-artist of a chart without `#SUBARTIST`.
- The declared display BPM is used for the main BPM and range on beatoraja selection screens.
- Missing audio and images of a difficulty patch are taken from the unique chart named by `#TARGETHASH` or `info.target_hash` in the same dropped source, also when the files are added to a library.
