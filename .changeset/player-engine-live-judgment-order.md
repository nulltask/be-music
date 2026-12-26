---
'@be-music/player-engine': patch
---

A live play now ends with the result that re-judging its replay gives in two cases where they differed. Near the top of the gauge, a Hell Charge tick and a miss in the same frame could reach the gauge in the wrong order and leave another final gauge. A scratch pressed just after a FREE ZONE's end could still count for the zone. A live play judged a whole frame at once, and a key press before the judgments that had fallen due since the last frame; it now settles each judgment at its own instant, as re-judging does, which also corrects the combo when a miss falls due just before a press. Re-judging itself is unchanged.
