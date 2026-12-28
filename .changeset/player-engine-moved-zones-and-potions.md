---
'@be-music/player-engine': patch
---

Fix DP FLIP on a chart with a FREE ZONE on one side only: its replay could not be opened. The zone's column stayed on its side, so the moved zone was recorded as a long note. FREE ZONE columns now change sides with the notes.
