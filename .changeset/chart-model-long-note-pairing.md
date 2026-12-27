---
'@be-music/chart-model': patch
---

Fixes long notes and sounds of BMS charts that write several objects at one place, or mix `#LNOBJ` with `5x` / `6x` channels. The charts it changes get new fingerprints:

- A `5x` / `6x` start that an `#LNOBJ` object ends is now one long note, as in LR2 and beatoraja. It was two ordinary notes.
- Two `5x` / `6x` objects at one position no longer turn every later start of the lane into an end.
- An `#LNOBJ` object at the position of a `5x` / `6x` object ends no note on whichever grid the two are written. It did when their grids differed.
- `collectSampleTriggers` leaves out an object that a later line of the same lane and position replaces, so rendered audio and previews no longer sound a note the player does not play.
