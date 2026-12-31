---
'@be-music/service-auth-client': minor
---

Add `@be-music/service-auth-client/scopes`: `SIGN_IN_SCOPES`, the scopes every sign-in asks for, and `API_SCOPE`, the one an API requires. Accounts allows its clients and API resources the same list, so the two cannot drift apart.
