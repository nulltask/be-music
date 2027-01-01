---
'@be-music/service-auth-client': minor
---

New `@be-music/service-auth-client/error-log`: `loggableError` leaves the parameters of a failed query, which can be session tokens or email addresses, out of a logged error, and `errorReason` tells why an expected failure happened in one line of text.

A speculative page load that would start a silent sign-in is now declined with `403` instead of `503`, so monitoring does not take it for a fault. A silent sign-in that cannot be started is logged.
