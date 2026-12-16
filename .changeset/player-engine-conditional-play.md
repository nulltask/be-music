---
'@be-music/player-engine': minor
---

Play KaleidBeat `#CONDITIONAL` branches: `resolvePlayChart(source, { conditionalBranches: true })` returns the chart with every branch as `conditionalChart`, and a play given it (`PlayerOptions.conditionalChart`) evaluates each block half a second before its time from the play's values (`conditionalLamp` supplies `LAMP`), plays the notes and sounds of the branch taken, and counts the chart with its `#DEFAULT` branches. The replay records each block and the branch it took (`chart.conditionalBlocks`, note `conditional` tags); re-judging, chart verification and replay playback (`conditionalSelections`) follow them, and `isReplayNotePlayed` and `isReplayDefaultNote` tell which notes a replay played.
