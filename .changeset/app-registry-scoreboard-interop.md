---
'@be-music/app-registry': minor
---

Link each chart on a track page to its Scoreboard ranking with its player count, and name the Scoreboard work the track's charts are filed under. Course pages link the course ranking, the LR2-placement ranking of a NONSTOP course and each stage's chart. A draft's page shows the work its charts belong to and the Registry's other tracks of it, as suggestions only. An hourly sweep records each track's work (`tracks.chartset_id`, migration 0013). The `RegistryLibrary` entrypoint also tells the Scoreboard where a chart or a course is published, lists the published difficulty tables and serves their files. Links to the Scoreboard use the new `SCOREBOARD_ORIGIN` binding instead of guessing from the host, which failed on `workers.dev`.
