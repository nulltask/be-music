---
'@be-music/player-browser': minor
---

Show the run and the record before it on a beatoraja skin's result and course result. The default skin always showed 0 for the run's score, max combo and miss count, NO PLAY and a previous score of 0. It now shows the run's numbers, the previous score, max combo, miss count and clear lamp, and the run's differences from them. The host passes the best record from before the play as `createResultScene`'s new `previousBest`; without a record the comparison with a previous max combo and miss count stays blank.

Show the running EX score, the highest EX score and the distance to the next rank on a beatoraja play skin that reads them on numbers 71, 72 and 154, and the last two on its result, instead of 0.
