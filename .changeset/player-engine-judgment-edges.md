---
'@be-music/player-engine': patch
---

Judge an input on the very microsecond of an edge alike in the play and from its replay. The play compared times in fractional seconds and the replay in whole microseconds, so re-judging a replay could give another result for a press on the edge of a window, for a note whose window ends at an LR2 negative-BPM reversal, and for a long note let go at its tail, whose lane was then not yet free for the next press.
