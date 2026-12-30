---
'@be-music/player-engine': patch
---

Mark the copies NOTES DOUBLE makes in a replay (`ReplayNote.doubled`). Under DBLCOPY a copy could share its source lane and its time with a note COPY had moved to another lane, and playback could not tell the two apart.
