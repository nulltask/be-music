---
'@be-music/app-registry': minor
---

Add the `RegistryLibrary` entrypoint, a service binding for the Scoreboard. It lists, adds and removes an Account's subscriptions, so the Scoreboard can serve the player's Library for the Account it has signed in, and says which subscriptions bring a target into the library. Each subscription keeps a revision after it is removed, so a delayed request with an older revision cannot restore it.

The binding also answers what the Registry's public pages show:

- where a chart or a course is published, and the published charts of an Artist, Team or track, each chart fingerprint counted once
- the newest public Release that delivers each chart, as a catalog entry of that chart alone, so the web player can list and play a chart from a Scoreboard list (`chartEntries`)
- which chart a file hash names, for the chart files the Registry has read itself (`chartFiles`)
- the published difficulty tables and their files
