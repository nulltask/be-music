---
'@be-music/player-browser': patch
---

Play the sounds a KaleidBeat chart brings: its `#DECIDEFILE` on the decide screen, its `#PLAYSTOPFILE` when the play fails, and its result sounds on a single play's result screen (`#RESULTFIRSTFILE` on the chart's first play, given as the result scene's new `firstPlay` option). They replace the theme's sounds, or play with them under `#SONGSOUNDMODE MIX`; a file that cannot be read leaves the theme's sound in its place.
