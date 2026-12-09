---
'@be-music/app-dashboard': patch
---

An avatar went missing in Be-Music Play after its owner changed their handle: the Scoreboard keeps the avatar address it read at sign-in, and Accounts answered the old handle's address with 404. Accounts now redirects a former handle's avatar to the current one, and serves avatars with `Cross-Origin-Resource-Policy: cross-origin` so the cross-origin isolated player can show them in every browser.
