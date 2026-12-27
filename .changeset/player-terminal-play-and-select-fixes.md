---
'@be-music/player-terminal': patch
---

Fix keyboard input and what the play, result and select screens show:

- Holding a key on a Windows terminal counted as a stream of presses. A held key is one press until it is released.
- No letter key worked in a terminal with the kitty keyboard protocol while Num Lock or Caps Lock was on.
- `SCORE` was shown out of 200000 under every judge ruleset. It is out of the ruleset's own maximum now, and left out where the score is the EX-SCORE.
- `NOTES` counted every mine hit as a judged note under the LR2 ruleset, during a play and on the result screen, so it reached the total early.
- Restarting a play went back to the high-speed the first run started with. It keeps the one the player changed to.
- Loading and select screen lines with full-width text ran past the edge of the terminal, and the text over a STAGEFILE took its colours from the wrong columns.
- `G` on the select screen went to the first entry instead of the last.
- With `--no-video-bga-streaming`, a play went on until a BGA video longer than the chart had ended. It ends with the chart, as with streaming and in the browser player.
