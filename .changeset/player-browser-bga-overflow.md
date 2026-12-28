---
'@be-music/player-browser': patch
---

Let a chart's large BGA images spill out of the BGA frame when it declares `#BGAOVERFLOW` (or bmson `bga.overflow`), or when KaleidBeat's guess holds and the song folder's file dates are known. The image keeps its scale against the 256 x 256 canvas and draws over the skin's decorations and, in the built-in, LR2 and beatoraja play views, over the lane covers. It stays under the notes, which remain hidden in the covered areas.
