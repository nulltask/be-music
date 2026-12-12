---
'@be-music/app-dashboard': patch
---

Fix signing in failing with `invalid_signature` after ten minutes on the sign-in page or the welcome, and a new sign-in being lost when the same request also ended a session signed out on another host.
