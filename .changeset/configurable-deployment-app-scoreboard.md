---
'@be-music/app-scoreboard': minor
---

The header's Play link and the footer use the origins the Worker configures (`AUTH_ISSUER` and the new `PLAY_ORIGIN` binding) instead of deriving them from the host. `cloudflare.config.ts` reads the domain or the workers.dev subdomain and the placement region from `SITE_DOMAIN`, `WORKERS_DEV_SUBDOMAIN` and `WORKER_PLACEMENT_REGION`, so another operator can deploy it without a domain of their own.
