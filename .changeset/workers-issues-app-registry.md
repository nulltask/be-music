---
'@be-music/app-registry': patch
---

Errors and `5xx` responses are now grouped in Workers Issues. Failures that were hidden are logged: a job that fails for good, an unreadable intake setting, and a page header that could not be read. Expected failures, such as Accounts not answering or a job attempt that runs again, are logged as one line of text.

A job whose draft could not be read because of a fault now answers `500` instead of `404`.
