---
'@be-music/player-skin-sdk': patch
---

`resolveCabinetLayout` gave the 48 KEY judgement and BPM panels 102 px and 84 px side by side, too narrow for their labels and values. When the right-hand column is under 240 px wide, which among the built-in play modes only 48 KEY is, the judgement panel now takes the column's whole width and the BPM and the tempo share the row under it, in the room the smaller BGA leaves. The other key counts keep their panels.
