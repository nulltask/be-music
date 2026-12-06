---
'@be-music/app-dashboard': minor
---

The Dashboard and Accounts footers link the Play and Scoreboard origins the Worker configures and the Dashboard's own origin, instead of deriving them from the host. `cloudflare.config.ts` reads the domain or the workers.dev subdomain and the placement region from `SITE_DOMAIN`, `WORKERS_DEV_SUBDOMAIN` and `WORKER_PLACEMENT_REGION`, so another operator can deploy it without a domain of their own.
