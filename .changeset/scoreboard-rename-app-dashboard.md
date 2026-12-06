---
'@be-music/app-dashboard': patch
---

The Dashboard and Accounts link to the Scoreboard at `scoreboard.be-music.app` instead of the Leaderboard, and register its OIDC client as `scoreboard`. Accounts moves its API resource and each client's grant to the configured `API_AUDIENCE` when it changes, so sign-in reaches the Scoreboard's API at its new address. The handles `leaderboard` and `scoreboard` are both reserved.
