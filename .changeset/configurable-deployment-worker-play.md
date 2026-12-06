---
'@be-music/worker-play': minor
---

The Worker writes the sibling services' origins into each page it serves and titles the preview from the new `PLAY_ENVIRONMENT` binding, so the player links the right services and says Preview on workers.dev too. `cloudflare.config.ts` reads the domain or the workers.dev subdomain from `SITE_DOMAIN` and `WORKERS_DEV_SUBDOMAIN`, so another operator can deploy it without a domain of their own.
