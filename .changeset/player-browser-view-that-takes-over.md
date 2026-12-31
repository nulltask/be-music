---
'@be-music/player-browser': patch
---

Changing the skin system during a play now keeps what the play had shown. An LR2 or beatoraja skin that took over started its scene timers only, so a held long note lost its glow, the last judgment with its combo and FAST / SLOW disappeared until the next one, and the full combo, full gauge, last note and failed effects of before the change never played. The skin now gets the play's events so far, each at its own time, and changing back and forth plays none of them twice. A seek or a PRACTICE loop still clears them.
