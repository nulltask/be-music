---
'@be-music/app-play': patch
---

Keep syncing after the player has been open for ten minutes. A session lasts that long, and only a few requests renewed it: after that, settings, favourites and library choices were no longer saved to the account until the page was opened again, rival targets and rival ghosts were missing, and the select screen lost your place and your rivals on each chart. Every request made for the player now renews a session that has ended and is sent again, and never under another account's session. A page that comes back from the browser's history also renews the session instead of loading again.
