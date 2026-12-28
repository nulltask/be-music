---
'@be-music/player-engine': minor
---

Fix the judgment cue of an empty POOR, which named no lane, so a press by the 2P player of a two-player play showed on the 1P side. The cue now carries the lane pressed, as LR2 and beatoraja have it, in a one-player double play too.

Tell more about an empty POOR (空POOR):

- The judge cue (`PlayerJudgeComboSignalState`) and a judgment that a seek rebuilds (`PlayerUISeekJudgment`) say that it is one with `poor`, because an empty POOR takes no note.
- The cue (`publishJudgeCombo` too) carries how early or late the press was for the nearest note in reach as `emptyPoorDeltaMs`. Its `deltaMs` stays absent, so the FAST / SLOW counts and the automatic judge timing do not change.
