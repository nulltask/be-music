---
'@be-music/app-dashboard': patch
---

Errors and `5xx` responses are now grouped in Workers Issues, and the top page and the Dashboard log why an account could not be read instead of hiding it.

Failed queries, including those Better Auth logs, no longer write their parameters, such as session tokens and email addresses, to the logs.
