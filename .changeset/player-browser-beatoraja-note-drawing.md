---
'@be-music/player-browser': patch
---

With Visual CONSTANT on, the body of a long note is cut at the note duration, without its end, and a long note whose head is further away is not drawn, as in beatoraja 0.9.0; the body reached past the notes that show.

A beatoraja skin's `offsetcenter` applies to the notes: it says which point of a note stays in place when an offset changes its size, notes grow on the beat around their own middle, and falling and hidden notes take the offsets.
