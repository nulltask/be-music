---
'@be-music/app-registry': minor
---

Add the `RegistryLibrary` entrypoint: a service binding lists, adds and removes an Account's subscriptions, so the Scoreboard can serve the player's Library for the Account it has signed in.

Keep a revision for each subscription after removal so a delayed request with an older revision cannot restore it.
