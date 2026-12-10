---
'@be-music/service-auth-client': minor
---

Share the sign-in state with Accounts and the other services: with `SHARED_SIGN_IN_DOMAIN`, a session stops counting once someone signs out on any host or signs in again, a sign-in on another host is picked up on the next page even after this service's own sign-out, and signing out here signs every host out. The new `./shared-sign-in` subpath reads and writes the site's shared cookie.
