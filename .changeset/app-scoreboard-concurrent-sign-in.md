---
'@be-music/app-scoreboard': patch
---

Fix a page opened while another tab was signing in showing up signed out, or a sign-in in one tab failing because another tab started one: each sign-in now keeps its transaction in its own cookie, and a silent sign-in pauses the next ones for a minute only after it fails, not while it runs.
