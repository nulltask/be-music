---
'@be-music/player-engine': patch
---

Fix the 2P player of a two-player play getting a full-combo lamp after an empty POOR in the modes where it breaks the combo (beatoraja's 5-key and PMS). The summary carried the full-combo verdict for the 1P player only, so the 2P player's lamp fell back to the judgment counts and became MAX where re-judging the replay gave NORMAL. Both players now get their own verdict, in the summary and in the recorded `results.secondPlayer`.
