[Japanese version](./README.ja.md)

# @be-music/app-scoreboard

This Hono app serves the Be-Music Scoreboard API on Cloudflare Workers and stores data in D1 and R2. [Service specification](../../docs/scoreboard.md)

<details>
<summary>Table of contents</summary>

- [What is implemented](#what-is-implemented)
- [Setup](#setup)
  - [Secrets](#secrets)
- [Database](#database)
- [Deploy](#deploy)
- [Pages](#pages)
  - [Icons](#icons)
- [Tests](#tests)

</details>

## What is implemented

- OIDC sign-in through the independent Accounts service, with guest accounts, passkeys and configured Discord/Google providers.
- `POST /api/v0/scores`: submits a replay (gzip). The server checks eligibility and the play and chart fingerprint
  documents (verification layers L1–L4, and L5 where the replay's chart can be compared with the play
  document), re-simulates the play under `lr2`,
  `beatoraja` and `dx`, stores the log in R2 and updates personal bests. A retried play is recognised; the same play
  from a second account is refused.
- `GET /api/v0/charts/:chartFingerprint/scoreboard` and `.../scoreboard/me`: rankings, with filters for assisted
  plays, anonymous players, and "played under this ruleset".
- `GET /api/v0/scores/:id` and `.../replay`.
- Course runs (docs/scoreboard.md section 6.1): `POST /api/v0/course-scores`, the latest runs, one run, its replay,
  hiding a run, a course, its ranking and my rank on it, with bests (the trophy best included) per course and ruleset.
- `GET /api/v0/openapi.json` (only with `ENABLE_PUBLIC_API=true`): the OpenAPI 3.1 document, generated from the routes' valibot schemas
  (`src/api/schemas.ts`), and its reference page at `/api-reference`. A copy is committed as
  [`openapi.json`](./openapi.json); the test fails when it is out of date, so refresh it with `vp test run -u` after
  changing the API.

- `GET /api/v0/library/subscriptions`, `GET`/`PUT`/`DELETE /api/v0/library/subscriptions/:type/:id` and `GET /api/v0/library/contains?type=&id=`: the signed-in Account's Be-Music Registry subscriptions and why a target is in its library, forwarded to the Registry's `RegistryLibrary` entrypoint through the `REGISTRY` service binding. Signed out they answer 401, a guest 403, and 503 without the binding.
- The `ScoreboardCharts` entrypoint answers the Registry, over its `SCOREBOARD` service binding, with the chart fingerprints of confirmed chart files, so a Registry Course over charts the Registry does not host shares these rankings. It also answers a listed chart's chartset and LR2 play counts, for the Registry's track and draft pages.
- Chart and course pages list where the Registry publishes the chart or the Course, and the hourly Cron Trigger follows the Registry's published difficulty tables, all through the `REGISTRY` binding ([ADR 0055](../../docs/adr/0055-registry-scoreboard-bindings.md)).

- Pages at the root of `scoreboard.be-music.app`: new scores and course runs (top), a score, a chart's rankings, a chartset, a course, a
  course run, and a player.

- `GET /api/v0/me/rivals/:handle/charts` and `POST /api/v0/charts/offers`: the charts a player and a rival are compared on, and where the Registry delivers charts a library does not hold ([rivals](../../docs/scoreboard.md#9-rivals-targets-and-ghosts)).
- `GET /api/v0/me/near`: the charts on which the player is just short of a clear or of the place above.
- `GET /api/v0/charts/:chartFingerprint/opponents`: the players whose best on a chart the caller can race as a ghost.
- `GET /api/v0/me/overtaken`: the charts on which a rival passed the player in the last 30 days.
- `POST /api/v0/charts/summaries`: how many players have played and cleared each of many charts, with the caller's rank and best rivals.

Score share cards are generated in the browser, uploaded through `PUT /api/v0/scores/:id/card` and served by `/scores/:id/card`.

The Worker checks submissions in this order (`src/api/v0.ts` and `src/scores/submit.ts`). [docs/scoreboard.md](../../docs/scoreboard.md) gives the rules behind each step in sections 5 and 6.

```mermaid
flowchart TD
  post(["POST /api/v0/scores"]) --> gate{"signed in, under the rate limit,<br/>a valid, eligible replay?"}
  gate -->|no| e4xx["401 / 429 / 400 / 422"]
  gate -->|yes| dup{"submission id<br/>already stored?"}
  dup -->|"yes, same player"| r200["200: the stored result"]
  dup -->|"yes, another account"| e409["409"]
  dup -->|no| docs{"documents match the<br/>fingerprints and the<br/>replay's chart (L1–L5)?"}
  docs -->|no| reject["409 / 422"]
  docs -->|yes| sim["re-simulate under<br/>lr2 · beatoraja · dx"]
  sim --> store["R2: replay<br/>D1: score, results, bests"]
  store --> r201["201: results and ranks"]
```

## Setup

`cf dev`, `cf build` and `cf deploy` bundle the Worker with the Cloudflare Vite plugin (`vite.config.ts`) from the
`src/index.ts` entrypoint `cloudflare.config.ts` names. It reads the workspace packages' sources through their `source`
export condition, so they need no build of their own. `cf dev` runs the Vite dev server, which reloads the Worker when
`src/` changes. To check the bundle without deploying:

```bash
pnpm --filter @be-music/app-scoreboard exec cf build
```

The resources already exist in the Be-Music account (D1 and R2 in APAC, one of each per environment); their D1 ids
come from `SCOREBOARD_D1_PRODUCTION_ID` and `SCOREBOARD_D1_PREVIEW_ID` (`scripts/cloudflare/env.ts`). For a new environment, create them and set its variable:

```bash
pnpm exec cf d1 create --name scoreboard-preview --primary-location-hint apac
```

```bash
pnpm exec cf r2 buckets create --name scoreboard-preview --location-hint apac
```

### Secrets

Production authentication is owned by [Accounts](../../docs/services.md#3-sign-in). This Worker needs `SESSION_SECRET` for its host-only OIDC cookie; provider secrets and signing keys belong to Accounts. The old local Better Auth adapter is restricted to localhost tests/development.

Store each environment's secret in the `be-music` vault of `my.1password.com`: `cloudflare-scoreboard-oidc/credential` for production, `cloudflare-scoreboard-preview-oidc/credential` for preview. `secrets/<environment>.env.tpl` contains references only. With the 1Password CLI signed in, `pnpm --filter @be-music/app-scoreboard run secrets:preview` installs the preview secret without printing values. Rotating `SESSION_SECRET` signs users out of this app only.

Use `cf`, not Wrangler, for anything that touches an account: Wrangler keeps its own login, which may be another
Cloudflare account.

A secret declared in `cloudflare.config.ts` is required on every deploy. The first deploy of a new Worker must carry it
in a file (`cf deploy --secrets-file`); a named pipe keeps the value off the disk:

```bash
d=$(mktemp -d) && mkfifo -m 600 "$d/secrets" && (op inject -i secrets/preview.env.tpl > "$d/secrets" &) && pnpm exec cf deploy --mode preview --secrets-file "$d/secrets"; rm -rf "$d"
```

Later deploys keep the secrets already set.

| Secret           | Purpose                                                                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET` | A separate random secret of at least 32 characters per app/environment; encrypts the OIDC app cookie                                                                    |
| `MODERATOR_SUBS` | Optional Worker secret. Set comma-separated Accounts subject IDs separately per environment. Without it, reports are stored and nobody can open the moderation queue.   |
| `VAPID_KEY`      | Optional Worker secret that signs push notifications ([how to make one](../../docs/services.md#8-notifications)). Without it, notifications only appear under the bell. |

## Database

The schema lives in `src/db/schema.ts`. After changing it, generate a migration and commit it:

```bash
pnpm --filter @be-music/app-scoreboard run db:generate
```

Migrations run before the deploy and must work with the code still running (add, switch, then remove):

```bash
pnpm --filter @be-music/app-scoreboard run db:migrate:preview
```

## Deploy

Two environments, like every service (docs/services.md section 2): `main` is production, `devel` the preview.

| Environment | Worker               | Host                              | D1                   | R2                   |
| ----------- | -------------------- | --------------------------------- | -------------------- | -------------------- |
| production  | `scoreboard`         | `scoreboard.be-music.app`         | `scoreboard`         | `scoreboard`         |
| preview     | `scoreboard-preview` | `scoreboard.preview.be-music.app` | `scoreboard-preview` | `scoreboard-preview` |

The Deploy workflow (`.github/workflows/deploy.yml`) runs on every push to `main` or `devel`. It applies the migrations
to the environment's D1, then deploys the Dashboard, the Registry, this Worker and the Player in that order: this
Worker signs in through the Dashboard's Accounts and binds the Registry, and the Player binds this Worker.

```mermaid
flowchart TD
  push([push]) --> branch{branch?}
  branch -->|main| prod
  branch -->|devel| prev
  subgraph prod[scoreboard]
    m1[db:migrate:production] --> d1[deploy]
  end
  subgraph prev[scoreboard-preview]
    m2[db:migrate:preview] --> d2[deploy:preview]
  end
```

`deploy` and `deploy:preview` generate the pages' assets, then `cf deploy` builds and deploys the Worker. To deploy by hand, run
the same commands in this package. A new Worker has no secrets yet, so its first deploy passes them with
`--secrets-file` (for example `cf deploy --secrets-file <(op inject -i secrets/production.env.tpl)`).

The Worker serves its pages and API on its own host. Accounts owns authentication and issues OIDC identities; the Scoreboard uses `@be-music/service-auth-client` and keeps its own host-only session cookie. The services do not share session cookies. See [Sign-in](../../docs/services.md#3-sign-in).

## Pages

The Hono routes render Lit templates through `@be-music/service-web-theme/server`, with Tailwind CSS v4 and [Basecoat](https://basecoatui.com) styles. Shared authentication, account identity, header, and language views come from the service theme; browser components use its `/client` entry. htmx handles requests and partial navigation, while Lit-owned status components use Shadow DOM to isolate their children from morphs. `src/pages/app.css` compiles into `src/pages/styles.generated.ts`, served from `/assets/app.<hash>.css`.

The stylesheet, the icons, the share card's font and the client script (`src/pages/*.generated.ts`) are generated, not kept in git.
`pnpm install`, `dev`, the deploys and the tests generate them; after changing the pages' classes, the icons or
`client/` while `cf dev` runs, regenerate them:

```bash
pnpm --filter @be-music/app-scoreboard run generate
```

`build:css`, `build:icons`, `build:fonts` and `build:client` run one step each. The share card sets Latin letters and figures in [Inter Tight](https://github.com/rsms/inter) (SIL Open Font License 1.1), served from `/assets/`.

### Icons

The pages' icon is `src/pages/icons/icon.svg`: the browser tab shows it as is. The home-screen icon (180 px) and the
web app manifest icons (192 / 512 px) are rendered from it. To change the icon, replace the SVG and rebuild:

```bash
pnpm --filter @be-music/app-scoreboard run build:icons
```

The icons are compiled into `src/pages/icons.generated.ts` and served from
`/assets/<name>.<hash>.<ext>`, next to `/manifest.webmanifest`. A hand-made PNG placed next to
the SVG (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) is used instead of its rendered one.

## Tests

`pnpm test` runs this package's tests with the rest of the workspace. The API tests drive the Hono app with real D1
and R2 bindings from Miniflare, so they also check the migrations.
