---
'@be-music/skin-beatoraja': minor
---

Show the finished run on a result skin, and compare it with the player's record from before the run, for a chart and a course, as beatoraja does:

- Numbers 71, 75 and 76 (and 171, 174 and 177) read the run's EX score, max combo and BP, where beatoraja's default skin shows SCORE, MAX COMBO and MISS COUNT; they always showed 0. The BP counts BAD, POOR and empty POOR and the notes a run that ended early never judged, as beatoraja's does.
- `BeatorajaResultInput.previousBest` takes the record (beatoraja's `getOldScore()`). Numbers 150 and 170 (its EX score), 173 (max combo), 176 (BP), 371 (clear lamp), 183 and 184 (score rate) and graphs 112 and 113 read it, and 152, 172, 175 and 178 the run's differences from it. Without a record its EX score is 0, and its max combo and BP and the differences from them draw nothing.
- The ops light for a run that beat or equalled the record's EX score, max combo, BP and score rate (330-332 and 335, 1330-1332 and 1335), and for the record's rank (320-327). They never lit, so a skin could not announce a new record. A first play is compared with an empty record: it updates every part it scored on, and the record's rank is F.
- The score numbers that need no record but read 0 are filled on a play and a result: the highest EX score (72), the distance to the next rank (154, `beatorajaNextRankDistance`), the rate again (155, 156), and the running EX score on 71 and 171 of a play.

`resolveBeatorajaResultNumber` returns `undefined` for a number that draws nothing, `resolveBeatorajaOptionIndex` takes the record's lamp as `previousLamp` for an image on ref 371, and `BEATORAJA_OP` and `BEATORAJA_NUM` name these ids.
