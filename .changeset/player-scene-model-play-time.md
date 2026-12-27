---
'@be-music/player-scene-model': minor
---

Fix the play time of a result at a tempo other than 1: `PlayResult.playSeconds` held chart time, so a play at 0.5x reported half the time it took. `playResultFromPlayState` now requires the tempo the play ran at (`PlayResultFacts.tempo`, in place of the optional `playSeconds`), and `PlayResult.playLengthSeconds` gives how long the whole chart takes at it.
