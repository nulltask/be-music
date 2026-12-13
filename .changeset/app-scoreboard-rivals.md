---
'@be-music/app-scoreboard': minor
---

Add rivals: a player follows up to 100 other players one way, without approval or a notice, from the buttons on a player page and on the player's rows in chart and course rankings, and manages them on the new `/rivals` page. A player can stop others from adding them or block one player, and both refusals answer alike. `rivals=1` on a chart's or a course's ranking, and the Rivals switch on their pages, keep only the signed-in player's rivals. The API gains `/me/rivals` and `/me/blocks`.
