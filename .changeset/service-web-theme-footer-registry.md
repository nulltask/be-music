---
'@be-music/service-web-theme': minor
---

Link the Registry from the service footer instead of Accounts, which the Dashboard already leads to: `SERVICE_NAMES` is now Dashboard, Play, Scoreboard and Registry, `serviceOrigins` returns the Registry's origin, and `configuredServiceOrigins` takes a configured `registry` and no longer adds `accounts`. `serviceSite` resolves a Registry host to its site, so the links of the Registry preview stay in the preview environment.

The Dashboard link opens `/dashboard`, because the top page of its host now introduces Be-Music.
