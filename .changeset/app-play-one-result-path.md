---
'@be-music/app-play': patch
---

Show every result the same way, whichever skin draws it. A play is now settled (its record, replay slots, replay file and Scoreboard entry) before a skin is picked for its result, and one path makes the result screen for a play, a course stage, a course and a NONSTOP run on every skin family. The symptoms this fixes:

- On a beatoraja skin, the first play of a chart did not play the chart's own first-play result sound.
- On a beatoraja skin, a NONSTOP result was not compared with the score target, as a course result is.
- A beatoraja result skin that did not load sent a play straight back to the select screen, and a course on to its next stage. The built-in result shows instead.
- On a beatoraja skin, the status line under a result did not say why a play set no record.
- A NONSTOP course replay played back did not show its course's replay slots.
