---
'@be-music/app-scoreboard': minor
---

Add the `ScoreboardCharts` entrypoint, which the Registry calls over a service binding. It looks up chart fingerprints by the hashes of confirmed chart files, so the Registry's Courses over charts it does not host share the Scoreboard's rankings, and answers the Registry's track and draft pages with a listed chart's chartset and LR2 play counts.
