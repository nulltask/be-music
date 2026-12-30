---
'@be-music/player-engine': patch
---

Refuse a replay of a chart with `#CONDITIONAL` blocks that is judged on other notes than it lists. `verifyReplayChart` compared the notes of `chart.notes` with the chart, but re-judging starts from `chart.arrangedNotes` and what each block did to them, so an edited replay could list every note and be judged on fewer. It now also judges the replay once as it was played and reports a `notes` mismatch when the notes in play at the end are not those of `chart.notes`. It takes the whole replay for this, no longer only its `chart` and `play`.
