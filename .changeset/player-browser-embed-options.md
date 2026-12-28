---
'@be-music/player-browser': minor
---

Add the play setting `hiSpeedMax`, the fastest hi-speed the player can pick in a play (6.0 without it), and `playAudioTail`, which keeps a play going until its last sound has rung out and counts that sound in the play time and the seek range (off by default).

Hand the invisible notes to skins that set `gameplay.drawsInvisibleNotes`. The Native skin now draws them: with "Show invisible notes" on, it showed none.
