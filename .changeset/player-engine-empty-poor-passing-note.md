---
'@be-music/player-engine': patch
---

Count the empty POOR of a 9 KEY press under beatoraja when its note was moved by the tempo of one `#CONDITIONAL` block and taken away by the next. The replay does not have the note at that place, so re-judging gave one empty POOR fewer than the play. It now reads the place from the press (`undecided`).
