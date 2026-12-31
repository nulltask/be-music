---
'@be-music/worker-play': patch
---

A file the player's build does not have, such as a script of an earlier deployment, is answered with a 404 instead of the player's page and status 200. The browser and the service worker stored that page as the script, so an installed player could be left with a copy that did not start. Paths that name a page still answer with the player.
