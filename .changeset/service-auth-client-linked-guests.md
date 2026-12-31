---
'@be-music/service-auth-client': minor
---

An account that has taken in many guests can sign in again. The session cookie listed every merged guest and passed the 4096 bytes a browser keeps at 18 of them, which sent each page through one silent sign-in after another. The tokens and the session now hold their number alone (`Identity.linkedGuestCount`, and `user.linkedGuestCount` of `/api/auth/get-session`), and the new `readLinkedGuests` asks Accounts for their names. A session or a return address too large for its cookie no longer starts such a loop: the page is shown signed out, and silent sign-ins pause. The new `./claims` entry holds the names and types of the claims Accounts and the services share.
