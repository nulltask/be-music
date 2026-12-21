---
'@be-music/registry-schema': minor
---

Add the service binding contract between the Registry and the Scoreboard: `RegistryLibraryAPI`, `ScoreboardChartsAPI` and the values that cross them, `askBinding` to call one with a time limit and a fallback, and `bindingFingerprints` to take the chart fingerprints a call may carry.

Expose subscription revisions and optional conditional writes on `RegistryLibraryAPI`.
