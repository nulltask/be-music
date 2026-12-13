---
'@be-music/app-scoreboard': minor
---

Add events: a player creates a ranking over one to ten charts and a period under one ruleset on the new `/events` page, and shares its link. Whoever has the link joins with any account, a guest one included, and `/events/:id` ranks the players who joined by the sum of their best EX scores on each chart among the unassisted plays accepted in the period. The API gains `/events`, `/events/{id}`, `/events/{id}/entry` and `/me/events`.
