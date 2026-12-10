---
'@be-music/player-engine': patch
---

`diffReplayOptions` no longer allocates when the options are unchanged, which a play scene checks every frame.
