---
'@be-music/app-scoreboard': patch
---

Errors and `5xx` responses are now grouped in Workers Issues. A creator page that cannot reach the Registry logs why, failed work after a response is logged as an error, and a failed query no longer writes its parameters to the logs.
