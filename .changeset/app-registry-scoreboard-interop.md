---
'@be-music/app-registry': minor
---

Link the Registry's works to the Scoreboard.

- Each chart on a track page links its Scoreboard ranking with its player count, and the page names the Scoreboard work the track's charts are filed under. An hourly sweep records each track's work.
- Artist, Team and track pages link the Scoreboard's statistics of their published charts.
- Course pages link the course ranking, the LR2-placement ranking of a NONSTOP course and each stage's chart.
- A registration's page shows the work its charts belong to and the Registry's other tracks of it, as suggestions only.

The links use the `SCOREBOARD_ORIGIN` binding, which a deployment on `workers.dev` needs. Without it they go to the sibling of the Registry's host.
