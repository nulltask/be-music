---
'@be-music/service-auth-client': minor
---

Add `readAccess`, which throws `IssuerUnavailableError` when the issuer's metadata or keys cannot be read, so a service can tell a token it cannot verify from one that is not valid; `verifyAccess` still returns `null` for both. Reading the issuer's metadata, and its keys for an access token, now gives up after `ISSUER_TIMEOUT_MS` (five seconds) instead of holding the request.
