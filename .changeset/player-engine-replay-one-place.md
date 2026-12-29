---
'@be-music/player-engine': minor
---

Give each fact of a play one place in a replay ([ADR 0076](https://github.com/nulltask/be-music/blob/devel/docs/adr/0076-replay-one-place.md)). The version of a replay and a course replay is now the semantic version `0.0.0`, and replays recorded before are refused: they said some things twice, and could disagree with themselves.

- `play.rules` names the ruleset, the version of every source's rules and the long-note semantics. `play.end` says how the play ended. Each option has a field of its own (`gauge`, `autoScratch`, `longNotes`, `mines`, `scroll`, `sevenToNine`, `battle`, `extraNotes`, `lr2Extra`, `lr2Mania`), and `play.options` refuses the name of an option that has one. An option that was off is left out.
- `chart.judgeRank` and `chart.total` hold what the chart wrote, with its unit. Note ids, input numbers, the note count and the counts of changes are gone, because the rest of the file gives them.
- A NONSTOP course replay holds the one play of its stitched chart instead of that play and a copy of each stage, which takes about half the size.
- `parseReplay` also refuses the wrong type of a flag, and lanes, names and dates it does not know.

Add `countReplayNotes`, `resolveJudgeRankPercent`, `createReplayRules`, `resolveReplayGaugePick`, `selectReplayOptions`, `resolveReplayNativeResult`, `resolveCourseReplayNativeResult`, `listCoursePlays`, `countCourseStages`, `listCourseStageReplays`, `createNonstopCourseReplay` and `countNonstopStagesReached`. `PlayerOptions.replayEnd` replaces `replayAbortedAtUs`, `replayExitedReversal` and `replayCompletedAtReversal`, and `PlayerOptions.conditionalLamp` is the name of a clear lamp instead of its index.
