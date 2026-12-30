---
'@be-music/player-browser': patch
---

Keep the viewer's own judging options out of a replay. Watching a replay played under LR2, DX Mode or plugout rules failed with "Selectable judgment algorithms belong to beatoraja 0.8.9." when the viewer had chosen the beatoraja judgment algorithm DURATION or LOWEST, and the viewer's lowest gauge for gauge auto-shift was used for a replay that recorded none.
