---
'@be-music/player-engine': patch
---

A live play now ends with the result that re-judging its replay gives where the two differed:

- Each judgment is settled at its own instant. A live play judged a whole frame at once, and a key press before the judgments that had fallen due since the last frame. Near the top of the gauge, a Hell Charge tick and a miss in the same frame could then leave another final gauge, and the combo was wrong when a miss fell due just before a press.
- A release that reaches the engine late, after a frame that ran past the time the key moved, is judged at its own time, as a press is. It was judged when the engine picked it up but recorded at its own time, so the end of a long note could be judged differently.
- A key event that arrives after such a frame has settled a miss or a Hell Charge tick is judged and recorded right after that judgment, which LR2 and beatoraja never take back either. The replay put the key event before it.
- Whether a key was down as a mine crosses the judge line is read in whole microseconds, the unit a replay records its inputs in. A key pressed or let go at the very microsecond of the crossing could be read the other way.
- A long note that ends exactly where a negative BPM starts to scroll the chart back stays open in the play instead of being completed.

Re-judging does not change in these cases, so recorded replays keep their results. It changes in one: a press on a lane whose long note is held, by a second key or a turn back of the scratch, sets off the lane's mines when re-judging as it does in the play. A replay with such a press can get another result than before.
