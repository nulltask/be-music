---
'@be-music/player-engine': minor
---

`verifyReplayChart` compares a NONSTOP play too when it is given the rebuilt stitched chart as its third argument, `StitchedChart`. The document of a stitched chart leaves a note some milliseconds of play, so the judged notes must also be at the exact times of the rebuilt chart. The mines and the potions of KaleidBeat are compared too.

It refused plays that were genuine:

- A play of a chart with two `#EXRANK` values so close that the play document holds them as one, such as 80 and 80.00001.
- A play of a chart with a `5x` / `6x` long note, or with overlapping notes, on a FREE ZONE column.

It accepted edits that raise a result:

- A mine turned into a potion, or a potion that refills more than the chart's.
- A missed note marked as the inner note of a FREE ZONE the chart does not have, which took it out of the note count.
- A note of a FREE ZONE column recorded as a scored one.
- Another judge rank or TOTAL on a chart with a negative BPM or STOP. The rest of such a chart is still not compared.

Re-judging ignores `undecided` on the presses of a chart without `#CONDITIONAL` blocks, where it took empty POORs away.
