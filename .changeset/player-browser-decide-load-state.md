---
'@be-music/player-browser': minor
---

Add `createBeatorajaDecideLoadState`, which gives a beatoraja decide skin the play about to start while its Lua `main()` runs, as `createBeatorajaResultLoadState` does for a result skin. Without it `main_state` read its defaults there, so a skin that makes a text of the chart's level as it loads showed level 0.
