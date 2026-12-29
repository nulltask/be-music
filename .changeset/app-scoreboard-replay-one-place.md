---
'@be-music/app-scoreboard': minor
---

Accept replays of version `0.0.0` only. A submission in the earlier format is refused with `invalid-replay`. Results already stored stay as they are, but their replays can no longer be played.

The Scoreboard also compares the BPM range of a replay, the number of mines a modifier removed and whether scroll REMOVE changed anything with the chart, since they decide which board the play ranks on. A play is identified by its chart, ruleset, gauge, end and inputs, so a later change of the replay format does not let the same play in twice.
