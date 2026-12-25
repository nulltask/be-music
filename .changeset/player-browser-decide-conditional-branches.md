---
'@be-music/player-browser': patch
---

Keep every `#CONDITIONAL` branch in the chart the decide screen hands to the play (`DecideScene.resolved`). It held the `#DEFAULT` content only, so a play made with it (`preResolved`) never took another branch.
