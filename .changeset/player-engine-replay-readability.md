---
'@be-music/player-engine': patch
---

Fix plays whose result or replay did not hold what was played:

- The 2P player of a two-player play is judged with the play's judge algorithm, LR2 GAMBOL and CUSTOM JUDGE, as the 1P player and the replay are. The live play judged them with the defaults.
- A replay of LR2's corrected HAZARD (`DEATH-CORRECTED`) with Gauge auto-shift on BEST CLEAR or SELECT TO UNDER can be read back. It was refused for an unknown gauge.
- A replay of a `#CONDITIONAL` play that left a `#DEFAULT` branch with a long note and a change of tempo or measure length can be read back. It could hold an end of the note before its head, which made the whole replay unreadable.
