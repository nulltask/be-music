---
'@be-music/player-engine': patch
---

Fix wrong full combos on charts with KaleidBeat `#CONDITIONAL` blocks. When the branch taken had more notes than its `#DEFAULT` branch, a play with a BAD or a POOR could still get the FULL COMBO, PERFECT or MAX lamp; when it had fewer, a play that hit every note could not. Such a play is now a full combo when every note it judged is GOOD or better, live, re-judged and in a course. Its summary and replay results carry the verdict in `fullCombo`, which `isFullCombo` and `resolveCourseClearLamp` now follow whenever it is present. Other charts keep their results, and a stored result without the field keeps its lamp until it is re-judged.
