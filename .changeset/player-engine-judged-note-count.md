---
'@be-music/player-engine': minor
---

Count every judged note of a play under LR2: the frame's `judgedNoteCount` lost one note for each empty POOR, so it never reached the chart's note count in a play that had any.

Add `countJudgedNotes`, `countJudgmentTotals` and `resolveResultJudgments` to `@be-music/player-engine/ruleset`: the one count of the notes judged, the notes missed, the combo breaks and the BP, which the records, the replay results and every screen now read. `countResultJudgedNotes` (`@be-music/player-engine/replay`) reads a replay's result the same way.
