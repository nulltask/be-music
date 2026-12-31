---
'@be-music/app-play': patch
---

Keep a play that the Scoreboard cannot read yet. A play made while the player and the Scoreboard ran different versions, as during a deployment, was refused and then deleted, although the next version would have taken it. Such a play now stays in the browser for 30 days and is sent again from time to time, without delaying the others. Only a play that no version takes, such as an auto play or one that another account has sent, is removed at once.
