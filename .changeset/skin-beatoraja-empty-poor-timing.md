---
'@be-music/skin-beatoraja': minor
---

`resolveBeatorajaJudgeEffect` times an empty POOR (空POOR) by its press, as beatoraja does, so the judge plate's FAST / SLOW op follows it instead of staying on the judgment before. An offset under 1 ms lights neither op.

Resolve the timing numbers of the 2P plate (526) and POPN 9 KEY's third plate (527) beside 525. Each plate reads its own latest judgment: `plateDeltasMs` replaces `lastJudgeDeltaMs` in `BeatorajaPlayNumberInput`, and a judge effect's `timing` carries the offset as `deltaMs`.
