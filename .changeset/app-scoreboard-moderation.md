---
'@be-music/app-scoreboard': minor
---

Players can now report a course run or another player, as well as a play.

Moderators can hide a play or course run from its own page without waiting for a report, hide a player's name, icon, bio and links, and suspend a player who keeps cheating. A suspended player's submissions are refused, and their plays leave the rankings and lists until the suspension is lifted. Every action can be undone.

The moderation page shows the score, the times and who reported it, and has lists of what is hidden, the suspended players and the history of who did what and why. Moderators can also open the plays they have hidden.

The moderation page moved from `/moderation` to `/admin`, as on the Registry. To anyone but a moderator, it and every path under it answer like a page that does not exist.
