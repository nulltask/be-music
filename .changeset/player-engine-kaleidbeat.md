---
'@be-music/player-engine': minor
---

Play KaleidBeat's extensions under every ruleset:

- HLN long notes (mode 4) are judged once and tick the gauge. An HLN let go early keeps its head judgment and its gauge ticks.
- Potion notes restore the gauge when held through. A frame's landmine notes carry `potion` for them, so that views can draw them apart from mines.
- Dummy objects are drawn and never judged; `PlayerUIFrameNote` carries `dummy` for them.
- Under `#OPTION STRICTMINE` the first mine or potion in reach on a lane takes a key press: it goes off inside the GREAT window, including just after the crossing, and the note behind it cannot be hit until it has passed.
- A FREE ZONE placed by `SF`–`SI` is one judged note of its scratch lane: a PGREAT when every tap inside it was hit, a GREAT when it was pressed at all and a missed POOR otherwise. The taps inside it are not judged or counted, and a press inside it charges no empty POOR.

Replays record the note type `potion`, `lnMode: 4`, `chartPlayOptions.options.strictMine`, and `zone` / `zoneInner` on the notes of a judged zone, and the simulators re-judge them. A potion that a lane option moved and a judged zone that DP FLIP moved keep the lane they were charted on, so that the Scoreboard can match them to the chart.
