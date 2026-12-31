---
'@be-music/player-engine': patch
---

Keep the end sound of a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` note an end sound in a NONSTOP course. It sounded at the note's end even when the note was let go early or never pressed. Where the same sound had come up earlier in the stage it took the place of the long note, which was then not judged, and at an end off the grid of the course it was judged as a note beside it.

The stitched chart of such a course changes, so its number of notes can too. The version of the stitching rules stays `0`: replays of other courses are read as before, and a run of such a course from before this change is refused where its chart had the end sound as a note.
