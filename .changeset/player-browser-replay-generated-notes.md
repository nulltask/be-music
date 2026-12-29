---
'@be-music/player-browser': patch
---

A replay no longer fails to open when the play combined several options that add notes, long notes or mines: LR2's ADD LONGNOTES or ADD MINES with beatoraja's LN and mine ADD options, EXTRA NOTE or ADDMINE, and D-BATTLE or BATTLE AS with any of them. Replays recorded before this open too.

Playback gives the right lane to each of two long notes or mines that shared a lane and a time before the lane options, as with NOTES DBLCOPY or ADDMINE. It could swap them, and with them their long-note mode or their damage.
