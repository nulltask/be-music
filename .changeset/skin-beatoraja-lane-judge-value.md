---
'@be-music/skin-beatoraja': minor
---

Give the per-lane judgment refs (500-519) beatoraja's values, so a two-image key beam lights on PERFECT alone and POPN 9 KEY's GREAT image shows for a GREAT only: 1 PERFECT, 2 / 3 GREAT, 4 / 5 GOOD and 6 / 7 BAD (FAST / SLOW), 8 while an LN is held, 10 / 11 an empty POOR and -1 on a lane the play's mode lacks. `beatorajaLaneJudgeValue`, `initialBeatorajaLaneJudgeValues` and `BEATORAJA_LANE_HOLD_VALUE` replace `beatorajaLaneJudgeImage` and `BEATORAJA_LANE_JUDGE_WINDOW_MS`: the value has no time limit.

Add `imageListIndex`, beatoraja's rule for every image list: a value past the end picks image 0 instead of the last image, and a negative value picks none. `imageRefFrame` follows it and returns `undefined` for a negative value.
