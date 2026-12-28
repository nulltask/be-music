---
'@be-music/player-browser': patch
---

Tell a beatoraja result skin when START and SELECT are held, by `main_state.start_pressed()` and `select_pressed()` and by bmz-player's ids 1920, 1921 and 1928 with their timers. They always read as released on the result screen, so BniTHM's gauge graph did not enlarge on START and its ranking panel did not open on SELECT.
