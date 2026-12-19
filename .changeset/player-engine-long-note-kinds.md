---
'@be-music/player-engine': minor
---

Play a chart's long notes as the kind the chart gives them under every judge ruleset. LR2 rules played every one as an LN, and That-Which-Must-Not-Be-Named and plugout rules played every one as a CN or HCN, so `#LNMODE`, `#CNOBJ`, `#HLNOBJ` and bmson's `t` had no effect there. A ruleset now supplies its windows and gauge ticks for the kinds its source lacks, and the note count, TOTAL and EX-SCORE total follow the kinds played (ADR 0063).

- Add the Long Note Override (`PlayerOptions.longNoteOverride`: `AUTO`, `FORCE_LN`, `FORCE_CN`, `FORCE_HCN`). A play in which it changed a note keeps no record.
- Record `play.longNoteSemantics`, `play.longNoteOverride`, its change count and each changed note's `sourceLNMode` in replays. A replay without `longNoteSemantics` keeps the result it had; `hasLegacyLongNoteStructure` and `hasLegacyCourseLongNoteStructure` tell whether it compares with a play today.
- Add `resolveReplayNoteStatistics`, which counts a replay's notes and judgments per kind as charted, as played and over the `#CONDITIONAL` branches taken.
- Remove `longNoteStyle` from the ruleset and from `PlayerRulesetInfo`.
- Fix re-judging a replay of a `#CONDITIONAL` chart: its gauge recovered too little, because the notes of every branch were counted.
