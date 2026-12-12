---
'@be-music/app-scoreboard': patch
---

Fix a player showing as signed out for up to ten minutes after keeping a guest account: a token made while the account was a guest now counts as the account it has become. Public pages no longer answer with a JSON error when a silent sign-in failed.
