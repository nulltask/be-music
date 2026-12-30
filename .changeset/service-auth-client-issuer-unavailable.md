---
'@be-music/service-auth-client': minor
---

Replace `verifyAccess` with `readAccess`, which throws `IssuerUnavailableError` when the issuer's metadata or keys cannot be read. `verifyAccess` returned `null` both then and for a token that is not valid, so a service could not tell the two apart. Reading the issuer's metadata, and its keys for an access token, now gives up after `ISSUER_TIMEOUT_MS` (five seconds) instead of holding the request.
