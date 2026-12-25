---
'@be-music/skin-beatoraja': minor
---

`resolveBeatorajaJudgeEffect` takes an optional `fullCombo`, the engine's own verdict, which decides when the full-combo timer (48 / 49) starts. On a chart with `#CONDITIONAL` blocks the combo cannot be compared with the note count, so the timer could start after a miss or never.
