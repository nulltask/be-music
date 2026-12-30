---
'@be-music/player-browser': patch
---

Read the `gamepad` and `shouldSkipGamepad` options of `createSelectScene`, `createDecideScene`, `createPlayScene` and `createResultScene`: the scenes left both out, so a host could not turn the pads off (`gamepad: false`) or hand in its own.
