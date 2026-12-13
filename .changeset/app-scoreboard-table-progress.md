---
'@be-music/app-scoreboard': minor
---

Add difficulty-table progress: a player's page links to each difficulty table the Scoreboard follows, and `/players/:handle/tables/:tableId` shows the clear lamps of their unassisted bests per level under each of the three rulesets side by side, with the charts of a level behind `?level=`. The Scoreboard reads the tables from their sites once a day, and a chart a table names is listed publicly with its first play. The API gains `GET /tables` and `GET /players/{handle}/tables/{tableId}`.
