---
'@be-music/worker-play': patch
---

The proxy for charts, tables and archives on other sites answers with `x-content-type-options: nosniff` and `content-security-policy: default-src 'none'; sandbox`, its errors included, so nothing it passes on runs as a page or a script of the player's origin. It names the upstream type only for archives, JSON, plain text, sounds, images and videos, and answers everything else as `application/octet-stream`.
