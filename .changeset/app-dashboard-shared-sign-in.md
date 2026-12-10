---
'@be-music/app-dashboard': minor
---

Fix signing in or out on one Be-Music host leaving the others as they were: Accounts writes its sign-in state to a cookie on the site's domain (`SHARED_SIGN_IN_DOMAIN`), so the services follow a sign-in or sign-out made here, and a sign-out on a service ends the Accounts session on its next request.
