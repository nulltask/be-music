---
'@be-music/app-registry': patch
---

Convert in new Containers under Cloudflare's Durable Object scheduling policy, since Cloudflare has deprecated the policy of the previous ones. A deployment now leaves a running Container alone unless it changes a conversion tool. A Container that does not start is waited for and tried again, like one the platform could not provide.
