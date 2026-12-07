---
'@be-music/app-registry': minor
---

Add the Be-Music Registry Worker with its first API: one Artist per Account projected from the Accounts profile, Organizations with owner, admin and editor roles, invitations, and publisher search. Creating requests take an `Idempotency-Key`, errors are `application/problem+json`, and every update is audited.
