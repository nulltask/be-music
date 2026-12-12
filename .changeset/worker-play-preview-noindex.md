---
'@be-music/worker-play': patch
---

Keep the preview out of search engines: every response carries `X-Robots-Tag: noindex`, because the embed and its assets are open without Cloudflare Access.
