---
'@be-music/skin-beatoraja': minor
---

Resolve graph types 110, 115 and 107 to the value of a bar, as beatoraja does. `resolveBeatorajaPlayGraphValue` and `resolveBeatorajaResultGraphValue` answer 110 with the EX score over every note, a play also answers 115 with the target's final EX score, and the new `resolveBeatorajaSelectGraphValue` answers 107 with the level of the focused HYPER chart. `resolveBeatorajaScorePolyline` and `resolveBeatorajaResultPolyline`, which drew 110 and 107 as lines, are removed, and so is `BeatorajaResultFacts.scoreHistory`, which only they read.
