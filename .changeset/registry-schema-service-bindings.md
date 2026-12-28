---
'@be-music/registry-schema': minor
---

Add the service binding contract between the Registry and the Scoreboard: `RegistryLibraryAPI`, `ScoreboardChartsAPI` and the values that cross them, `askBinding` to call one with a time limit and a fallback, `bindingFingerprints` to take the chart fingerprints a call may carry, and `bindingHashes` with `MAX_BINDING_HASHES` to take its well-formed file hashes.

- Subscriptions name an Artist, a Team, a Package, a track or a `chart`, and `RegistryLibraryAPI` exposes their revisions and optional conditional writes.
- The optional `libraryReasons` says which subscriptions bring a target into an Account's library (`LibraryReason`).
- The optional `chartEntries` answers, for each chart fingerprint, the newest public Release that delivers the chart (`RegistryChartEntry`), and `chartFiles` the charts each file hash names.
