---
'@be-music/player-engine': patch
---

Re-judge a press shortly before a `#CONDITIONAL` block as it was played where the branches differ in tempo. A press that hit the `#DEFAULT` version of a note keeps the branch's version out of the play, but the replay told the two apart by their times, so re-judging had both and counted a note too many. It now records the time of the `#DEFAULT` one (`defaultTimeUs` on a note of `chart.arrangedNotes`).
