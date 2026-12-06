---
'@be-music/app-scoreboard': patch
---

The Leaderboard is now the Scoreboard: the package is `@be-music/app-scoreboard`, the site moves to `scoreboard.be-music.app` (preview `scoreboard.preview.be-music.app`), the Worker, D1 database, R2 bucket and OIDC client are named `scoreboard`, and the ranking endpoints move from `/api/v0/charts/:chartFingerprint/leaderboard` and `/api/v0/courses/:courseFingerprint/leaderboard` to `.../scoreboard`.
