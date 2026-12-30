---
'@be-music/player-engine': patch
---

Count a charge note once when a `#CONDITIONAL` block takes its tail back to its head. The play judged it as a tap but still expected two judgments, so hitting every note did not make a full combo, and re-judging the replay reached another note count.
