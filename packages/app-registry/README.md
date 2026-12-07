[Japanese version](./README.ja.md)

# @be-music/app-registry

This Hono app is the Be-Music Registry Worker on Cloudflare Workers. It stores data in D1 and, later, R2. [Implementation specification](../../docs/registry-spec.md)

## What is implemented

The publisher part of the Registry HTTP API v1 (specification sections 3.4 and 7):

- `GET` / `PATCH /v1/me/artist`: the Account's one Artist, created on first use. Its slug and display name follow the Accounts public profile; the Registry stores only the bio and links.
- `GET /v1/me/publishers`: the Publishers the Account can publish as (its Artist and its Organizations, with its role).
- `GET /v1/artists`, `GET /v1/organizations` (`?q=&cursor=&limit=`) and `GET /v1/artists/:id`, `GET /v1/organizations/:id`.
- `POST /v1/organizations` and `PATCH /v1/organizations/:id`: create a team, change its name or slug.
- `GET /v1/organizations/:id/members`, `PATCH` / `DELETE /v1/organizations/:id/members/:accountId`: members, role changes, leaving and removal. The last owner can neither leave nor be demoted.
- `GET` / `POST /v1/organizations/:id/invitations` and `POST /v1/invitations/:id/accept`: invitations to one Account, by its Artist, that expire after 7 days.

Updates need a signed-in Account that is not a guest: an Accounts access token bound to this API, or the Registry's host-only session with an exact `Origin`. Creating POSTs take an `Idempotency-Key`. Errors are `application/problem+json`. Every update writes an audit event.

Drafts, uploads, the scan, releases and the author pages come in the next steps of the implementation order (specification section 12).

## Setup

Create the D1 databases (`cf d1 create registry`, `cf d1 create registry-preview`) and put their IDs in `REGISTRY_D1_PRODUCTION_ID` and `REGISTRY_D1_PREVIEW_ID` (`.env.cloudflare`). Create the R2 buckets `registry-staging`, `registry-artifacts` and their `-preview` counterparts, and set `SESSION_SECRET` with `cf secret put`. The Dashboard registers the `registry` OIDC client from `SERVICE_NAMES` (`scripts/cloudflare/env.ts`).

## Database

`pnpm db:generate` writes a migration from `src/db/schema.ts`. `pnpm db:migrate:local`, `db:migrate:preview` and `db:migrate:production` apply them.

## Tests

`pnpm test --project @be-music/app-registry` runs the API against a workerd D1 (Miniflare), with a fake Accounts.
