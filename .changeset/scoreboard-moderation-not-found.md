---
'@be-music/app-scoreboard': patch
---

Sending a moderation form without being a moderator answers 404, as the moderation page does. It used to answer 403, which showed that the route exists.
