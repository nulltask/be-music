---
'@be-music/app-scoreboard': patch
---

Fix signing in or out on another Be-Music host not reaching this one: it now shares the sign-in state on the site's domain, so it signs in on its next page after a sign-in elsewhere, signs out with any other host, and signing out here signs every host out, Accounts included.
