---
'@be-music/player-engine': minor
---

Add the `{ kind: 'auto-play', enabled }` input command: a host hands the lanes of a running manual play to AUTO, or back to the player, without a seek. The audio, the clock, the score, the gauge and the combo go on, AUTO finishes the long notes in flight, and the play records no replay. A seek waiting for the same tick applies after the hand-over, so a play AUTO starts partway counts the notes before the second sought. A replay, an AUTO play and a two-player play ignore it.
