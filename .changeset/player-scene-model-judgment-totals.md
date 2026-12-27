---
'@be-music/player-scene-model': minor
---

Add `countJudgmentTotals`, the one count of the notes judged, the notes missed, the combo breaks and the BP behind every screen: the first three leave out the empty POORs and the mine hits, and the BP includes them. `DisplayedScore` is a score whose POOR count may include the empty POORs, with `judgedPoor` beside it.

Read a play that hit every note as a full combo when it also hit mines under LR2. The mine hits count in the POORs, and the max combo then fell back to the last combo published.

Give the second player's result of a two-player play its own `judgedPoor` and mine hits, as the first player's has.
