---
'@be-music/app-scoreboard': patch
---

A player who has taken in many guests can sign in again. The Scoreboard asks Accounts which guests to merge only when there are more than it has merged, so signed-in requests no longer look up each guest. A token of a guest who was merged before ever opening the Scoreboard no longer makes a separate player.
