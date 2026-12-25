---
'@be-music/player-browser': patch
---

Fix the BP that a play records on a chart with `#CONDITIONAL` blocks, which was too high after a shorter branch and too low when a longer one was given up mid-way. The play's result now carries the engine's count of the notes played, `playedNoteCount`, for the chart's record and for a course stage.
