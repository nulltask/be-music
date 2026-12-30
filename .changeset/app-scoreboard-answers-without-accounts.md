---
'@be-music/app-scoreboard': patch
---

The Scoreboard's pages and public API no longer answer a signed-in player with an error while Accounts does not respond: they answer as they do signed out. Submissions, other changes and the player's own pages and data answer `503` (`accounts-unavailable` from the API) until Accounts can confirm the player again, instead of `500`, or `401` for an access token.
