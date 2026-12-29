---
'@be-music/app-scoreboard': minor
---

A play is accepted only if its replay is in the current format, so plays recorded with earlier versions of Be-Music can no longer be submitted. Scores already on the Scoreboard stay. Results that were marked as judged by the earlier long-note rules no longer appear on the pages.

The public chart API moves from `/api/v1` to `/api/public/v0`: version 0 may change without its path moving.

The hourly job that filled in older plays from their replays is removed.
