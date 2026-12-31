---
'@be-music/service-auth-client': patch
---

`/api/auth/get-session` now names the guests merged into the account, as `user.linkedGuests`, so that a page can bring over what it kept for them. It is left out when there are none.
