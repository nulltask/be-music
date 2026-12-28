---
'@be-music/player-scene-model': minor
---

Export the engine's `countJudgmentTotals`, the one count of the notes judged, the notes missed, the combo breaks and the BP behind every screen: the first three leave out the empty POORs and the mine hits, and the BP includes them. `DisplayedScore` is a score with the POOR to show beside its counts (`shownPoor`), which includes the empty POORs under LR2.

Read a play that hit every note as a full combo when it also hit mines under LR2. The mine hits count in the POORs, and the max combo then fell back to the last combo published. On a chart with `#CONDITIONAL` blocks, whose branches may hold more or fewer notes than the chart, the max combo of a full combo is the notes the play hit.

Give the second player's result of a two-player play its own `judgedPoor` and mine hits, as the first player's has.
