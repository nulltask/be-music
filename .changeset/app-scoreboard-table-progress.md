---
'@be-music/app-scoreboard': minor
---

Add difficulty-table progress: a player's page links to each difficulty table the Scoreboard follows, and `/players/:handle/tables/:tableId` shows the clear lamps of their unassisted bests per level under each of the three rulesets side by side, with the charts of a level behind `?level=`. A link with a player's former handle leads to their new one.

- The Scoreboard reads a fixed list of tables from their sites once a day, and follows every difficulty table the Registry publishes until the Registry no longer does.
- A chart a table names is listed publicly once its chart file is confirmed.
- The API gains `GET /tables` and `GET /players/{handle}/tables/{tableId}`.
- The pages are hidden unless the deployment sets `SHOW_TABLE_PROGRESS` to `true`; the API and the stored data do not depend on it.
