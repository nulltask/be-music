---
'@be-music/player-browser': minor
---

Show a replay ghost's POOR count: on the touch layout the 2P judgment table left it blank, because the ghost's figures reached the view without it.

A play view now reads how the play stands only from the `PlayFrame` it draws. The frame has the score, the gauge, FAST / SLOW and the judgment plates as `standing` and the 2P player, a ghost included, as `second`, which replaces `state2P`. `PlayfieldRuntime` no longer has the state, the score, the gauge, the clock, the pause or the held lanes, so the parts of one frame cannot show two moments or two different 2P players. The frame's `notes` and `beat`, which no view read, are gone.
