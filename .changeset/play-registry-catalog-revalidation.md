---
'@be-music/app-play': patch
---

Revalidate loaded Registry catalogs with ETags and reuse the last complete snapshot on a 304 response.

If a later page fails, even with HTTP 404 or 410, keep the complete catalog until a refresh succeeds.
