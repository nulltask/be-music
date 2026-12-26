---
'@be-music/player-engine': minor
---

Tell how early or late the press of an empty POOR (空POOR) was for the nearest note in reach: the judge cue (`PlayerJudgeComboSignalState`, `publishJudgeCombo`) carries it as `emptyPoorDeltaMs`. Its `deltaMs` stays absent, so the FAST / SLOW counts and the automatic judge timing do not change.
