---
'@be-music/app-registry': patch
---

Add conversion Containers under Cloudflare's Durable Object scheduling policy, since Cloudflare has deprecated the policy of the present ones. The preview and `cf dev` convert in them; production keeps the present Containers until it is switched. A Container that does not start is now waited for and tried again, like one the platform could not provide.
