---
'@be-music/app-dashboard': patch
---

Open the Dashboard and the Accounts pages with a malformed language cookie, which failed every page until the cookie was cleared.

- Answer 404 for a profile address with a malformed percent-escape instead of an error.
- Answer `HEAD` on the top page, the Dashboard and their files as `GET` is answered. It returned 404.
