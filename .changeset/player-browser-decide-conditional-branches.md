---
'@be-music/player-browser': patch
---

Keep every `#CONDITIONAL` branch in the chart the decide screen hands to the play (`DecideScene.resolved`). It held the `#DEFAULT` content only, so a play made with it (`preResolved`) never took another branch.

LN MODE now also decides the undefined long notes of the `#WHEN` / `#ELSEWHEN` branches. With CHARGE NOTE or HELL CHARGE NOTE they stayed plain long notes, while the rest of the chart changed.
