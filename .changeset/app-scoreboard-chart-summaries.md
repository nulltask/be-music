---
'@be-music/app-scoreboard': minor
---

`POST /api/v0/charts/summaries` says of up to 200 charts at once how many players have a record, how many cleared it and how many have a FULL COMBO or better, and for a signed-in player their rank and their three best rivals, so the web player can show them on its select screen. A chart that is not listed yet is summarized only for a player with a record on it, and counts only that player.
