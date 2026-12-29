---
'@be-music/app-scoreboard': minor
---

Accept replays of version `0.0.0` only. A submission in the earlier format is refused with `invalid-replay`. Results already stored stay as they are, but their replays can no longer be played.

The Scoreboard also checks the BPM range of a replay, the number of mines REMOVE took away and what scroll REMOVE changed against the chart, since they decide which board the play ranks on. A play sent from this release on is identified by its chart, ruleset, gauge, end and inputs, so a later change of the replay format does not let it in twice.
