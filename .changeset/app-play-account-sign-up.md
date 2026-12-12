---
'@be-music/app-play': patch
---

Fix the handle and name typed in the sign-up dialog being lost: Accounts asks for them once the account is made, so the dialog now only offers how to sign in. A guest who signs in to another account reaches the Accounts sign-in page instead of returning as the same guest.
