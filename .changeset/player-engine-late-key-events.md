---
'@be-music/player-engine': patch
---

A live play now ends with the result that re-judging its replay gives even when a key event reaches the engine late, after a frame that ran past the time the key moved. A release was judged when the engine picked it up but recorded at its own time, so the replay could judge the end of a long note differently; the release is now judged at its own time, as a press is. When that frame had already settled a miss, a Hell Charge tick or a FREE ZONE's end, the play kept the judgment but the replay put the key event before it; the event is now judged and recorded right after that judgment, which LR2 and beatoraja never take back either. Re-judging itself is unchanged, so recorded replays keep their results.
