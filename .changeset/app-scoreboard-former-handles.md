---
'@be-music/app-scoreboard': patch
---

Fix visitors being sent in circles between two addresses after a player took an old handle back: a browser kept the redirects of a former handle for good, and now checks them every time.
