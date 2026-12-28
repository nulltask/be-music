---
'@be-music/app-registry': patch
---

Keep a preview deployment out of search engines: with `REGISTRY_ENVIRONMENT` set to `preview`, every response, including published files on the content host, carries `X-Robots-Tag: noindex`.
