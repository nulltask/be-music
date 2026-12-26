---
'@be-music/player-engine': patch
---

AUTO play on a chart with KaleidBeat `#CONDITIONAL` blocks no longer plays the keysounds of the branches that were not taken. It queued the sound of every note as it came due, whichever branch the note was in. It now plays only those of the notes in play, long-note end sounds and the notes inside a FREE ZONE included, and does the same when AUTO takes the lanes of a manual play partway; in a two-player AUTO play each side follows its own player's branches. Charts without `#CONDITIONAL` are unchanged.
