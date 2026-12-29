---
'@be-music/player-engine': patch
---

Refuse a replay or a course replay that holds a field this version does not know, instead of dropping the field and replaying or re-judging the play without it. The `ReplayParseError` names the field by its path, such as `play.customJudgment: unknown field`. Names in `play.native`, `play.options`, `play.optionChanges[].values` and `results` stay open.
