---
'@be-music/skin-lr2': patch
---

Fix the play time, the time remaining and the song progress (numbers 161 to 164, slider 6 and bar graph 1) at a tempo other than 1: they followed chart time, and now follow the time played as LR2 does. `LR2PlayFrame.time` carries it, in place of `LR2PlayView.totalSeconds`.
