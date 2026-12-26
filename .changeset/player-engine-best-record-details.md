---
'@be-music/player-engine': minor
---

A best record keeps more of what was played: the judgment counts, early and late, and the displayed score of the play with the best EX score, the clears and the fails, the date of the last play, and the options the chart was played with as LR2 keeps them (`resolveLR2ClearOptions`). A record from before keeps what it has.

- `PlayerTotals` and `addPlayToTotals` add up every play of a player: plays, clears, fails, judgments, the combo carried from play to play (`resolvePlayComboRuns`) and the time played.
- `resolveGaugeBorders` on `/ruleset` gives the maximum and the clear border of every gauge of a mode under a ruleset.
