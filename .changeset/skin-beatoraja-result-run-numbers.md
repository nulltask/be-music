---
'@be-music/skin-beatoraja': minor
---

Show the finished run's EX score, max combo and BP on numbers 71, 75 and 76 (and 171, 174 and 177) of a result skin, where beatoraja's default skin reads SCORE, MAX COMBO and MISS COUNT: they always showed 0. The BP counts BAD, POOR and empty POOR and the notes a run that ended early never judged, as beatoraja's does.

Read the numbers a result compares the run with as beatoraja does without a stored record: the difference in EX score (152, 172) is the run's EX score, and the record's max combo and BP and the differences from them (173, 175, 176, 178) draw nothing instead of 0. `resolveBeatorajaResultNumber` returns `undefined` for a number that draws nothing, and `BEATORAJA_NUM` names these ids.
