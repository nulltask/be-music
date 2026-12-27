---
'@be-music/player-skin-sdk': minor
---

Add `judgmentTotals` to the gameplay runtime and to its second player: the notes judged, the notes missed, the combo breaks, the empty POORs and the BP, counted the same way under every ruleset. `resolveRuntimeJudgmentTotals` returns them, or works them out where a host gives none. `poor` stays the count the ruleset shows.

Hold the pacemaker and the best score to the notes judged. Under LR2 each empty POOR and mine hit moved `resolveScorePace` a note ahead, so the target ran away from a player who had missed nothing.

Show no combo break for the empty POORs and mine hits of an LR2 result: `resolveResultTrackRows` counted them, so a full combo could read COMBO BREAK 4.
