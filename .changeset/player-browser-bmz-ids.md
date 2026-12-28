---
'@be-music/player-browser': minor
---

Show what bmz-player's own ids ask for on the decide, play and result screens of beatoraja skins, and of LR2 skins written for beatoraja: the chart's text, the last judgment of the scratch and of the keys apart, a notice of the next BPM change, the grades around the score, the key mode, the long-note policy, a course's stages and more. A skin that draws the chart's text itself does not get Be-Music's own over it.

A beatoraja result skin is told when START and SELECT are held, by ids 1920, 1921 and 1928 with their timers and by `main_state.start_pressed()` and `select_pressed()`, so BniTHM's gauge graph enlarges on START and its ranking panel opens on SELECT.

`createDecideScene` takes the `judgeRuleset` the play will run under, which such a skin shows.
