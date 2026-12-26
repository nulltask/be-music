---
'@be-music/player-engine': minor
---

Play KaleidBeat's extensions: HLN long notes (mode 4) under every ruleset, potion notes that restore the gauge when held through, dummy objects that are drawn and never judged, and `#OPTION STRICTMINE`, under which the first mine or potion in reach on a lane takes a key press under every ruleset: it goes off inside the GREAT window, including just after the crossing, and the note behind it cannot be hit until it has passed. An HLN let go early keeps its head judgment and its gauge ticks under every ruleset. A FREE ZONE placed by `SF`–`SI` is one judged note of its scratch lane under every ruleset: a PGREAT when every tap inside it was hit, a GREAT when it was pressed at all and a missed POOR otherwise; the taps inside it are not judged or counted, and a press inside it charges no empty POOR. BM98's `17` / `27` FREE ZONE is judged the same way. Replays record the note type `potion`, `lnMode: 4`, `chartPlayOptions.options.strictMine`, and `zone` / `zoneInner` on the notes of a judged zone, and the simulators re-judge them.

NONSTOP stitching rule 5 keeps FREE ZONE judgments across stages. Earlier replays retain individual tap scoring. The engine reports overlapping zones on the same side of a stage when it cannot preserve their boundaries. Where two stages meet, a later stage's zone that starts before the earlier one ends is left out.

Keep declared 4K, 6K and 8K keyboards in NONSTOP courses under stitching rule 5.
