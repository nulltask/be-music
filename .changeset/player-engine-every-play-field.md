---
'@be-music/player-engine': patch
---

A best record updated by a course stage no longer keeps the early / late counts and the score of the play it beat when the stage's result carries none; they went with the new play's judgments.

The reader and the recorder of a replay's play section now name every field of `ReplayPlay`, and the best-record merges every field of `BestRecord`, so a field added to one of them can no longer be lost silently. Only the wording of some `ReplayParseError` messages changes.
