---
'@be-music/app-scoreboard': minor
---

`GET /api/v0/me/rivals/{handle}/charts` lists the charts a player and one of their rivals are compared on: where the rival leads, where the scores are within 1% of the chart's maximum, what only the rival has cleared, and what the rival played lately. The maximum counts the chart's judgments, so a charge note counts twice, and each chart carries its `judgmentCount`. `POST /api/v0/charts/offers` says where the Be-Music Registry delivers charts, so the web player can list a chart its library does not hold. Both use a rate limit apart from the submissions'.
