---
'@be-music/skin-beatoraja': minor
---

Compare a result with the player's record from before the run. `BeatorajaResultInput.previousBest` takes it, and numbers 150 and 170 (its EX score), 173 (max combo), 176 (BP) and 371 (clear lamp), and the run's differences from them (152, 172, 175, 178), follow beatoraja's `getOldScore()`; they always read as if nothing were stored. `resolveBeatorajaOptionIndex` takes the record's lamp as `previousLamp` for an image on ref 371.

Fill the score numbers that need no record but read 0: the highest EX score (72), the distance to the next rank (154, `beatorajaNextRankDistance`) and the rate again (155, 156) on a play and a result, and the running EX score on 71 and 171 of a play.
