---
'@be-music/skin-beatoraja': minor
---

Show the judgment and its timing on the judge plates as beatoraja does:

- `resolveBeatorajaJudgeEffect` times an empty POOR (空POOR) by its press, so the plate's FAST / SLOW op follows it instead of staying on the judgment before. It shows the MISS image of a `judge[]` entry (the sixth) instead of the POOR one.
- A PERFECT lights neither FAST nor SLOW, AUTO PLAY's included; it used to light the one of the press, or keep the one of the judgment before. An offset under 1 ms lights neither op either.
- The timing numbers of the 2P plate (526) and POPN 9 KEY's third plate (527) are resolved beside 525, each from its plate's own latest judgment: `plateDeltasMs` replaces `lastJudgeDeltaMs` in `BeatorajaPlayNumberInput`, and a judge effect's `timing` carries the offset as `deltaMs`.
- POPN 9 KEY's third plate shows the BAD, POOR and MISS images for its own judgments. They followed the first plate's, so a break on the third plate drew nothing or the wrong image. `judgeOpForKind` returns the new `BEATORAJA_OP.P3_JUDGE_BAD`, `P3_JUDGE_POOR` and `P3_JUDGE_MISS` for them.
