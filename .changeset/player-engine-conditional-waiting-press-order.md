---
'@be-music/player-engine': patch
---

Fix re-judging a replay of a chart with `#CONDITIONAL` blocks giving another maximum combo or gauge than the play, and other counts when the gauge ended the play. A press that waited for a block is now judged after the judgments made meanwhile on other lanes, as in the play. ANY KEY, `STRICTMINE` and the BADs LR2 carries on to the next note now find the notes where they stood when the key was pressed. Saved replays of such charts can get another result than before.
