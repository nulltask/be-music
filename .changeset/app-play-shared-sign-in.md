---
'@be-music/app-play': patch
---

Fix the player staying signed out after a sign-in on another Be-Music host when its page came from the service worker's cache or the back-forward cache, which skip the Worker's silent sign-in: on start and on a restored page, the player asks whether a silent sign-in would succeed and runs it.
