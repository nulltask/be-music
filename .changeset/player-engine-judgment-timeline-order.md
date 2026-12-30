---
'@be-music/player-engine': patch
---

Keep a replay's judgment timeline in time order. Past an LR2 negative-BPM reversal each judgment carried its mirrored time, and a very short long note pressed after its tail the time of the tail, so a later judgment could stand before an earlier one and a ghost showed the wrong combo, EX-SCORE and gauge. `atUs` now follows the running clock.

A run whose survival gauge emptied past a reversal is also judged under other rulesets up to that point; the presses between the mirrored time and it were left out.
