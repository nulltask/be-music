---
'@be-music/player-engine': patch
---

Accept a course run with a stage given up before its last stage in `checkCourseReplayEligibility`: LR2's course gauge goes on past a stage given up while it holds, so such a run is an ordinary failed run. The reason `aborted` no longer exists there.

Fix `rejudgeCourseReplay` reporting such a run as `truncated` under a ruleset whose course ends on the stage given up, when the run failed a later stage under the ruleset it was played with. The run is complete there, so it is `simulated`.
