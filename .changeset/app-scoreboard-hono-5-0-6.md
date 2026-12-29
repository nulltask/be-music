---
'@be-music/app-scoreboard': patch
---

Update hono to 5.0.6, which includes security fixes: a `HEAD` request now cancels the streaming body of the `GET` route that answers it, and the request validator no longer takes quadratic time on a crafted `Content-Type` header.
