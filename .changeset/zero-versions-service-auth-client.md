---
'@be-music/service-auth-client': patch
---

Remove the reading of the sign-in cookie that all sign-ins shared before each had its own. A sign-in started with that cookie has to be started again.
