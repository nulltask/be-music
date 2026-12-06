---
'@be-music/app-dashboard': patch
---

Signing in to the Scoreboard failed with `invalid_target` after the rename: Accounts kept the API resource and its client grants on the old Leaderboard audience. Provisioning now moves them to the configured `API_AUDIENCE` whenever it changes.
