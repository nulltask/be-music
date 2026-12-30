---
'@be-music/player-engine': patch
---

Stop a two-player replay's 2P side where its gauge emptied when the 1P side played on. The 1P player on a That-Which-Must-Not-Be-Named gauge, which plays on when empty, and the 2P player on a survival gauge left `play.endOnFailure` out of the replay, so watching it or judging it again went on judging the 2P side. The replay now records it when either player's gauge ends their judging.

A player whose empty gauge ends nothing is also judged to the end under other rulesets, instead of only up to where it emptied.
