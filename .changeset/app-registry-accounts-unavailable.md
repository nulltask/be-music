---
'@be-music/app-registry': patch
---

Answer an API request with an access token `503` `accounts-unavailable`, not `401`, while Accounts cannot be asked whether the token is valid, so a client does not take its user for signed out. Reading an Account's profile gives up after five seconds, and an answer from Accounts that is not a profile is a `503` too, where it was a `500`.
