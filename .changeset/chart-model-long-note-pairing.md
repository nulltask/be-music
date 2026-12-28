---
'@be-music/chart-model': minor
---

Fixes long notes and sounds of BMS charts that write several objects at one place or `#LNOBJ` objects in a row, or mix `#LNOBJ` with `5x` / `6x` channels. The charts it changes get new fingerprints:

- `#LNOBJ` objects in a row pair as in LR2: one with no note to end is an ordinary note, and the next one ends it as a long note. It used to stay a tap, and so did every one after it.
- An `#LNOBJ` object no longer ends a note that lies before a `5x` / `6x` long note of the same lane, which laid one long note over the other. The note stays a tap, as in beatoraja.
- A `5x` / `6x` start that an `#LNOBJ` object ends is now one long note, as in LR2 and beatoraja. It was two ordinary notes.
- Two `5x` / `6x` objects at one position no longer turn every later start of the lane into an end.
- An `#LNOBJ` object at the position of a `5x` / `6x` object ends no note on whichever grid the two are written. It did when their grids differed.
- A note added in an editor at a place where several lines have an object no longer stops the `#LNOBJ` end on the last of those lines from ending its long note. The added note itself was not played.
- `collectSampleTriggers` and `ResolvedChart.sampleTriggers` leave out an object that a later line of the same lane and position replaces, with a note or an `#LNOBJ` end, so rendered audio and previews no longer sound a note the player does not play.

Add `pairLaneObjects` and `createLaneRoleReader`, the one reading of which objects of a lane start and end its long notes: `#LNTYPE 1` pairs, `#LNOBJ` and KaleidBeat's end objects. `resolveBMSLongNotes` and `resolveLNOBJLongNotes` are built on them.
