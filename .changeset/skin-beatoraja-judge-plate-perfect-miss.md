---
'@be-music/skin-beatoraja': patch
---

Fix two differences from beatoraja on the judge plate. A PERFECT now lights neither FAST nor SLOW, AUTO PLAY's included; it used to light the one of the press, or keep the one of the judgment before. An empty POOR (空POOR) now shows the MISS image of a `judge[]` entry (the sixth) instead of the POOR one, so `resolveBeatorajaJudgeEffect` returns MISS's op for it.

Show the BAD, POOR and MISS images on POPN 9 KEY's third plate for its own judgments. They followed the first plate's, so a break on the third plate drew nothing or the wrong image. `judgeOpForKind` returns the new `BEATORAJA_OP.P3_JUDGE_BAD`, `P3_JUDGE_POOR` and `P3_JUDGE_MISS` for them.
