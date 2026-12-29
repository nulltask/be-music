---
'@be-music/player-engine': patch
---

Under beatoraja's 9 KEY rules, pick a long note up again when its key goes back down exactly 200 ms after a release. A rounding error could make the play judge that press too late, for a BAD, while re-judging the replay kept the note.
