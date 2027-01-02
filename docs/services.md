[Japanese version](./services.ja.md)

# Services and environments

> Status: Dashboard, Accounts, Player, Scoreboard, Registry and Donate have production and preview deployments. Accounts runs in the Dashboard Worker on the Dashboard host, owns authentication and issues OIDC identities; app cookies are host-only. The Registry opened in production on 2026-12-29 with its intake paused ([Registry operations](./registry-operations.md) §4); Editor remains planned.

## 1. Services

Be-Music is split into one Worker per service, each on its own subdomain. Every service signs in with the same
Be-Music account.

| Service    | Production host           | What it does                                                                                               |
| ---------- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Dashboard  | `be-music.app`            | The top page introduces Be-Music; `/dashboard` is the signed-in user's home, linking to every service      |
| Accounts   | `be-music.app`            | Sign-in, accounts, passkeys; the OIDC provider every other service uses. Part of the Dashboard Worker      |
| Player     | `play.be-music.app`       | The browser player                                                                                         |
| Scoreboard | `scoreboard.be-music.app` | Rankings                                                                                                   |
| Registry   | `registry.be-music.app`   | Users register charts, songs, courses and dan certifications, each public, private or unlisted (link only) |
| Editor     | `edit.be-music.app`       | BMS / bmson editor; publishes to the Registry or exports BMS / bmson locally                               |
| Donate     | `donate.be-music.app`     | Donations toward server and infrastructure costs                                                           |

```mermaid
flowchart LR
  subgraph clients[OIDC clients]
    P[Player]
    L[Scoreboard]
    R[Registry]
    E[Editor]
    D[Donate]
  end
  subgraph worker[Dashboard Worker]
    H[Dashboard]
    A[Accounts]
  end
  clients -->|sign in| A
  E -->|publish| R
  P -->|fetch charts| R
  P -->|submit scores| L
  R -->|serve files| C[User content domain]
```

- The Editor works without signing in for local export; publishing to the Registry needs an account.
- The Registry's draft design is the [Be-Music Registry implementation specification](./registry-spec.md).
- Courses and dan certifications refer to charts by the [Be-Music Fingerprint](./fingerprint-spec.md), the same key the
  Scoreboard uses.
- Donations never unlock features. Supporters are listed only with their consent, as a thank-you.

## 2. Environments

Every service has a production and a preview environment. They share nothing: separate Workers, databases, buckets,
secrets and accounts.

| Service    | Production                | Preview                           | Worker (production / preview)       |
| ---------- | ------------------------- | --------------------------------- | ----------------------------------- |
| Dashboard  | `be-music.app`            | `preview.be-music.app`            | `dashboard` / `dashboard-preview`   |
| Accounts   | `be-music.app`            | `preview.be-music.app`            | `dashboard` / `dashboard-preview`   |
| Player     | `play.be-music.app`       | `play.preview.be-music.app`       | `play` / `play-preview`             |
| Scoreboard | `scoreboard.be-music.app` | `scoreboard.preview.be-music.app` | `scoreboard` / `scoreboard-preview` |
| Registry   | `registry.be-music.app`   | `registry.preview.be-music.app`   | `registry` / `registry-preview`     |
| Editor     | `edit.be-music.app`       | `edit.preview.be-music.app`       | `edit` / `edit-preview`             |
| Donate     | `donate.be-music.app`     | `donate.preview.be-music.app`     | `donate` / `donate-preview`         |

- **Worker names** follow `<service>` and `<service>-preview`. Storage resources (D1, R2, KV) may keep their current
  names where they cannot be renamed.
- **Branches**: every service deploys `main` to production and `devel` to preview, through GitHub Actions.

```mermaid
flowchart LR
  M[main] --> PR[production<br/>*.be-music.app]
  V[devel] --> PV[preview<br/>*.preview.be-music.app]
```

- **Other branches** are not deployed and have no preview URL. Authentication is supported at the fixed production and preview origins; register another exact client/callback explicitly to add a deployment.
- **Third-party services** have separate preview credentials: their own Discord and Google OAuth applications, and
  Stripe test-mode keys for `donate-preview`. Discord's redirect URI is
  `https://be-music.app/api/auth/callback/discord` in production and
  `https://preview.be-music.app/api/auth/callback/discord` in preview. Google's redirect URI is
  `https://be-music.app/api/auth/callback/google` in production and
  `https://preview.be-music.app/api/auth/callback/google` in preview.
- **Visibility**: preview hosts sit behind Cloudflare Access (section 2.1), which also keeps search engines out. The
  Player and the Registry, parts of which stay public, send `X-Robots-Tag: noindex` on every preview response,
  including the user content host's; the Player's web fonts, which skip the Worker (section 6), are the exception.
- **Certificates**: hosts two levels below `be-music.app` (`play.preview.be-music.app`) are not covered by the zone's
  universal certificate (`*.be-music.app`). Worker custom domains issue one certificate per hostname; check this on the
  first preview host.

### 2.1 Preview access

Only allowed people can open the preview. One Cloudflare Access application covers `preview.be-music.app` and
`*.preview.be-music.app`; its policy allows the email addresses in one rule group, signed in with GitHub or
with a one-time PIN sent by email, so testers need no GitHub account. Production stays public.

```mermaid
flowchart LR
  U[Browser] --> A{Cloudflare Access}
  A -->|allowed| W[Preview Workers]
  subgraph workers[Preview Workers]
    P[play-preview] -.->|Service Binding| D[dashboard-preview]
    L[scoreboard-preview] -.->|Service Binding| D
  end
```

- **Calls between Workers** never cross Access. A relying party reaches Accounts (OIDC discovery, token and JWKS)
  through its `ACCOUNTS` Service Binding to the Dashboard Worker (`@be-music/service-auth-client`), not the public
  network. A Worker without the binding uses `fetch`, which Access would block. Donate, in its own repository, needs
  the same binding before its preview host can go behind Access.
- **No other way in**: `play-preview`, `scoreboard-preview`, `dashboard-preview` and `registry-preview` turn off
  `workers.dev` and version preview URLs, so they answer only on their custom domains.
- **The web app manifest** is requested with credentials (`crossorigin="use-credentials"`), so the Player still
  installs behind Access.
- **One host stays public**: the preview's user content host (`usercontent.preview.be-music.app`) has an Access
  application of its own with a Bypass policy, which wins over the wildcard for that host alone. Players outside the
  browser read published files anonymously and cannot sign in to Access; the host serves only files of published
  releases ([ADR 0048](./adr/0048-user-content-subdomain.md)). `access-apply.ts` creates it when `USER_CONTENT_DOMAIN`
  is a subdomain of the site.
- **Four paths of the Registry stay public**: `registry.preview.be-music.app/v0/*`, `/preview/*`, `/bemuse/*` and
  `/tables/*` have an Access application with the same Bypass policy. The Player reads the Registry's API and a draft's
  preview link from its own origin, and Bemuse reads the Bemuse catalogs from its own; a cross-origin `fetch` carries no
  Access session. beatoraja reads the difficulty tables outside a browser and cannot sign in to Access. The Registry's
  other pages and signing in to Accounts stay behind Access. The API and a table's author pages, which also live under
  `/tables/`, authorize each request as in production, and a preview link is a signed token that expires.
- **The Scoreboard summary stays public**: `scoreboard.preview.be-music.app/api/v0/me/summary` has an Access
  application with the same Bypass policy, because the Dashboard's page reads it from its own origin. The summary
  answers only a Scoreboard session, and the Scoreboard's pages and signing in to Accounts stay behind Access.
- **The Player's embed stays public**: `play.preview.be-music.app/embed/*`, `/assets/*`, `/ffmpeg-core/*` and
  `/favicon.svg` have an Access application with the same Bypass policy, because a Registry track page frames the embed,
  and an iframe from another site carries no Access session; Access's sign-in page also refuses to be framed. These
  paths are the player's public build and the embed page, which signs no one in and records nothing. The player's own
  page, the URL proxy and the Scoreboard API stay behind Access.
- **Setting it up**: `scripts/cloudflare/access.ts` defines the application and policy, and
  `node scripts/cloudflare/access-apply.ts` prints them; `--apply` creates or updates them. It reads
  `CLOUDFLARE_ACCOUNT_ID`, `SITE_DOMAIN`, `CLOUDFLARE_API_TOKEN` (Access: Apps and Policies Edit; Access: Organizations, Identity
  Providers, and Groups Read) from the environment or `.env.cloudflare`. Before the first run, add the GitHub and
  One-time PIN login methods (Settings → Authentication) and the rule group below in Zero Trust.
- **Who may open it**: the rule group `Be-Music preview testers` (Zero Trust → Access controls → Policies → Rule groups)
  lists the allowed addresses in an Include rule with the Emails selector. Add or remove people there; the script
  refers to the group and never changes it, so nothing needs applying again. The addresses are personal data and stay
  out of the repository. Access sends no invitation, so send testers the URL. Removing someone stops new sign-ins;
  revoke their session as well to end one that is still open (up to a month).

## 3. Sign-in

The Accounts service is an OpenID Connect provider (Better Auth), with the issuer `https://be-music.app/api/auth`. It runs in the Dashboard Worker, and the Dashboard reads its session directly ([ADR 0039](./adr/0039-accounts-in-dashboard.md)). Every other service is a client of it, with a session
cookie of its own on its own host. Services never share a cookie, so the same code works when a self-hosted instance
puts its services on unrelated domains (section 5).

```mermaid
sequenceDiagram
  actor U as User
  participant P as Player
  participant A as Accounts
  participant L as Scoreboard
  U->>P: open (signed out)
  P->>U: redirect to Accounts (PKCE)
  U->>A: sign in (Discord, Google, passkey)
  A->>U: redirect back with a code
  U->>P: callback
  P->>A: exchange the code for tokens
  P->>U: Player's own session cookie
  U->>L: open the Scoreboard
  L->>U: redirect to Accounts
  A->>U: already signed in, redirect back at once
```

- **Single sign-on**: once signed in to Accounts, every other service signs the user in without showing a page. The
  services are first-party clients, so there is no consent screen.
- **Identity**: services store a user as `(issuer, sub)`. Keeping the issuer leaves room for signing in with another
  instance's accounts later.
- **Sign-in methods** live in Accounts only: Discord, Google and passkeys, plus guest sessions. Device authorization for the terminal player remains planned. A signed-in account can later link a passkey, Discord, and Google from the account page. Linking keeps that account, including when the provider email differs.
- **Passkeys** are bound to one relying party ID per environment: `be-music.app` in production and
  `preview.be-music.app` in preview. Passkeys are only used on the Dashboard host, where Accounts runs, so this works wherever the other
  services live.
- **Calls between services** go through the server: the browser talks to its own service, which calls another
  service's API with the user's access token. The callee verifies the token against Accounts' JWKS, so services share
  no database and need no CORS for signed-in calls. Public read-only endpoints may allow CORS.
- **Sessions and sign-out**: each app has a separate encrypted `__Host-be-music.session` cookie, valid for at most 10 minutes and never longer than its tokens. Tokens stay in HttpOnly cookies and server-side requests; browser session endpoints expose identity only. A browser drops a cookie over 4096 bytes, so a token holds single values alone (`TokenClaims`), and whatever grows with the account is in the UserInfo answer. A session too large for its cookie counts as a failed sign-in. There are no refresh tokens. Once an app session expires, the next page the user opens in that app signs them in again through Accounts without a prompt while the Accounts session lasts; Sign in does the same. A page that stays open renews it in a hidden frame before a request that needs it: the Registry when a request is refused, the Player before it sends a play and when any other request made for its player is refused, or answered as for a signed-out one. The Player then sends the request again only if the session is of the account the page belongs to. The authorization response carries `Cross-Origin-Resource-Policy: same-site`, because the cross-origin isolated Player would otherwise have that redirect blocked in its frame. Where the services share a site domain, one cookie on that domain carries the sign-in state ([ADR 0050](./adr/0050-shared-sign-in-state.md)): signing in on any host signs the others in on their next page, and signing out on any host signs every host out, Accounts included, on its next request. On `workers.dev`, where each host is a site of its own, app sign-out clears only that app's cookie, and app sessions outlive an Accounts sign-out by up to 10 minutes.
- **A guest's session**: a guest has no way to sign in again, so its session may register a passkey at any age, where a kept account needs one younger than a day. Keeping the account replaces the Accounts session, so every service that shares the sign-in state reads the account again on its next page instead of showing the guest until its own session ends. A service that lets a guest sign in to another account adds `choose_account=1` to its sign-in URL: Accounts then shows its sign-in page instead of returning as the same guest, and the guest's plays move to the account signed in to.
- **How long a sign-in may take**: Accounts' signed request (`oauth_query`) lasts 10 minutes. The sign-in page and the welcome make the same request again when it has ended; the app keeps its state for an hour. A silent sign-in that fails for any reason shows the page signed out and pauses for a minute.
- **Redirect URIs** are registered per client and matched exactly, including in preview. Clients use authorization code + S256 PKCE, `state`, `nonce`, issuer/audience checks and signed ID-token verification. Public first-party clients have no client secret and cannot register other clients. APIs accept resource-bound access tokens with the `be-music:api` scope, not ID tokens. Accounts writes its clients and API resources from the code on every deployment, over the rows an earlier version left, so a change of the scopes or lifetimes reaches a deployed database without a migration.

### Welcome after sign-up

After sign-up, Accounts shows two screens at `/welcome`:

1. **Profile**: choose a display name or skip setup. The field omits the placeholders `Anonymous` and `Player`. Expand the optional settings to change the handle (checked as you type with `GET /api/profile/handle`) and avatar. A guest sees only the avatar there.
2. **Done**: return to the app that requested sign-in. After direct registration, choose Play, Scoreboard, Registry or the dashboard. Guests can add a passkey or link Google or Discord here. Guests who started on the home page can go straight to Play.

```mermaid
flowchart LR
  signUp[Sign-up] --> check{welcomed?}
  check -->|no| profile[Profile]
  profile --> finish[Done]
  finish -->|optional for guests| link[Add a sign-in method]
  link --> finish
  finish --> back[Open the app]
  check -->|yes| back
```

- **Who sees it**: a profile whose `onboarded_at` is empty. Reaching the final screen records the time (`POST /api/profile/onboarded`). Profiles that existed before the welcome count as welcomed (migration `0003`).
- **Keeping a guest account** welcomes it again: the placeholder name `Anonymous` becomes `Player`, as the Scoreboard renames it, and `onboarded_at` is cleared so the player can name the account they now keep (`onAccountKept`).
- **Where it comes in**: the sign-in page script sends a new account to `/welcome` before it continues the app's sign-in request (`oauth_query`), so the authorization code is made only afterwards; `/account` and `/dashboard` redirect there too, while the top page stays open. `next` is a path on this host only.
- **Start with a passkey** on the sign-in page makes a guest account and registers a passkey for it at once, so a passkey can start an account without a guest step the player sees. If the passkey is not created, the welcome says that the account is a guest for now.

### Handles

A new account gets a generated handle: an adjective, a noun and four digits, such as `happy_note_0427` (`generateHandle` in `@be-music/service-avatar`). [ADR 0071](./adr/0071-handle-changes.md) explains the rules for changing it, which `packages/app-dashboard/src/accounts/profiles.ts` applies:

- **Guests** keep the generated handle. Adding a passkey, Google or Discord lets them choose one.
- **Changes** are limited to one in 30 days. The first pick and going back to the previous handle need no wait.
- **The previous handle** stays reserved for the account without an end. Earlier ones stay reserved for 180 days after the account left them.
- **A former handle's URL** leads to the account's current handle until another account takes it.

`PATCH /api/profile` answers `403` with `guest-handle`, or with `handle-change-too-soon` and `nextChangeAt`.

### 3.1 Identity ownership and migration

Accounts has its own D1 (`dashboard` / `dashboard-preview`) for users, provider links, passkeys, sessions, signing keys and OAuth client state. It never calls the Scoreboard during login.

The Scoreboard owns scores and keeps a projection of the public profiles, which Accounts owns ([Storage ownership](#storage-ownership)). `oidc_identity` maps `(issuer, subject)` to its local player ID. A verified token creates the local mirror/profile lazily; email is never a linking key. Existing mappings keep the original player IDs and score ownership. The tokens count the guests merged into the account, and Accounts' UserInfo answer names them, so the Scoreboard can transfer guest plays idempotently when an account is linked, without giving Accounts access to score tables.

When Accounts moved into the Dashboard Worker, its database was recreated empty and the one-time identity and profile migration scripts were removed ([ADR 0039](./adr/0039-accounts-in-dashboard.md)). Scoreboard mappings under the former issuer `https://accounts.be-music.app/api/auth` no longer match any account.

`legacy-auth.ts` is confined to localhost tests/development. Public deployments fail closed without OIDC configuration and cannot accept the old shared session cookie.

## 4. User content

- Files users upload to the Registry (BMS, audio, images) are served from a host that serves nothing else:
  `usercontent.be-music.app`, and `usercontent.preview.be-music.app` for the preview. It is a subdomain of the site, allowed under
  the conditions of [ADR 0048](./adr/0048-user-content-subdomain.md): nothing it serves can run script, it sets no
  cookies, and the services' cookies are host-only. An instance may use a separate registrable domain instead.
- Every file is served through the Registry's delivery handler, which checks the release's publication state; no bucket
  is public.
- The Registry needs terms of use, a takedown request channel and reporting before it accepts uploads, since BMS often
  uses third-party music.

## 5. Self-hosting

The source is public, and an instance may run its services on any hosts. Everything the official instance pins is
configuration:

| Setting                 | Meaning                                                                |
| ----------------------- | ---------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`         | The service's own origin; callback URLs derive from it                 |
| `AUTH_ISSUER`           | Exact issuer, e.g. `https://example.com/api/auth`                      |
| `OIDC_CLIENT_ID`        | Registered public PKCE client ID                                       |
| `SESSION_SECRET`        | A separate random secret of at least 32 characters per app/environment |
| `API_AUDIENCE`          | Exact protected API resource URI                                       |
| `REGISTRY_API_AUDIENCE` | Accounts only; the Registry's API resource URI, a resource of its own  |
| `OIDC_CLIENTS`          | Accounts JSON map of client ID to exact app origin                     |
| `PASSKEY_RP_ID`         | Accounts only; the relying party ID, e.g. the Dashboard host           |
| `USER_CONTENT_ORIGIN`   | Registry only; where uploaded files are served from                    |

- Accounts reads its list of clients and redirect URIs from configuration.
- Discord and Google are optional: an instance can start with passkeys and guest sessions only. Discord sign-in
  reads `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` on the Dashboard Worker, which runs Accounts. The official instance stores them in
  the `be-music` vault (`discord` for production, `discord-preview` for preview). Google sign-in reads
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the same vault (`google` for production, `google-preview` for
  preview). Better Auth's `BETTER_AUTH_SECRET` is in the same vault (`cloudflare-dashboard-better-auth` for production,
  `cloudflare-dashboard-preview-better-auth` for preview). `pnpm --filter @be-music/app-dashboard run secrets:preview`
  and `secrets:production` install them without printing the values.
- D1 database IDs, Worker names and Service Binding targets come from deploy configuration, not from source.
- Calls to outside services (such as BMS Search) can be turned off.
- Donations, the donation site and the Be-Music name and logo belong to the official instance; links to them in the
  player are configurable.

## 6. Deployment

| Service    | Today                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------ |
| Dashboard  | `dashboard` / `dashboard-preview`: the introduction (`/`) and the Dashboard (`/dashboard`) |
| Accounts   | Part of `dashboard` / `dashboard-preview`: the OIDC provider and its D1                    |
| Player     | `play` / `play-preview` (`packages/worker-play`, serving `@be-music/app-play`'s build)     |
| Scoreboard | `scoreboard` / `scoreboard-preview`, pages at the root of its host                         |
| Registry   | `registry` / `registry-preview` (`packages/app-registry`)                                  |
| Donate     | `donate` / `donate-preview`, OIDC login and public financial data                          |

The monorepo Workers deploy with `cf` from `cloudflare.config.ts`; Donate uses Wrangler in its private content repository. `.github/workflows/deploy.yml` deploys `main` to
production and `devel` to the preview. All of them run in the Be-Music Cloudflare account, which bills only Be-Music.
Its `workers.dev` subdomain is `be-music.workers.dev`.

The account ID and the D1 database IDs are not in the repository. `cloudflare.config.ts` and the `db:migrate:*` scripts read `CLOUDFLARE_ACCOUNT_ID`, `DASHBOARD_D1_PREVIEW_ID`, `DASHBOARD_D1_PRODUCTION_ID`, `SCOREBOARD_D1_PREVIEW_ID`, `SCOREBOARD_D1_PRODUCTION_ID`, `REGISTRY_D1_PREVIEW_ID` and `REGISTRY_D1_PRODUCTION_ID` from the environment (`scripts/cloudflare/env.ts`). So do where the services answer and where the Workers run, so another operator can deploy Be-Music to their own account, with or without a domain of their own. `SITE_DOMAIN` is the production domain (`be-music.app`), whose zone must be in the account: the Dashboard runs on it, every other service on a subdomain, and the preview under `preview.<SITE_DOMAIN>`. Without a domain, `WORKERS_DEV_SUBDOMAIN` is the account's `workers.dev` subdomain and each Worker answers on `<worker>.<subdomain>.workers.dev` (`dashboard`, `play`, `scoreboard`, `registry`, and `dashboard-preview` and so on for the preview); the preview is then public unless Access is turned on for each Worker's `workers.dev` route. `WORKER_PLACEMENT_REGION` (`aws:ap-northeast-1`) pins the Scoreboard and Dashboard Workers to the cloud region of their D1 primaries, and leaving it empty runs them next to the visitor. The deploy workflow sets the IDs from GitHub secrets and the rest from GitHub variables of the same names; to deploy from a machine, copy `.env.cloudflare.example` to the git-ignored `.env.cloudflare` and fill it in. A deploy or a remote migration without them fails rather than using whichever account `cf` is signed in to (only one of `SITE_DOMAIN` and `WORKERS_DEV_SUBDOMAIN` is needed, and `WORKER_PLACEMENT_REGION` is optional); `cf dev` and `--local` migrations run without them and link the official `be-music.app` hosts.

The services link to each other through the origins their bindings carry, not by guessing from their own host, because `workers.dev` hosts share no parent domain: the Dashboard and Accounts use `PLAY_ORIGIN`, `SCOREBOARD_ORIGIN` and `OIDC_CLIENTS`, the Scoreboard uses `AUTH_ISSUER`, `PLAY_ORIGIN` and `REGISTRY_ORIGIN`, and the Registry uses `SCOREBOARD_ORIGIN` for its links to the Scoreboard ([ADR 0055](./adr/0055-registry-scoreboard-bindings.md)). One Player build serves every deployment, so the `play` Worker writes the origins into each page it serves as a `<meta name="be-music-service-origins">` element (`packages/worker-play/src/service-origins.ts`), and `PLAY_ENVIRONMENT` gives the preview its title on any host. A page without them, such as one from a local dev server, derives its siblings from its host and falls back to `be-music.app`.

The Player is an installable web app with a service worker ([player-browser.md](./player-browser.md#installing-the-player)). The `play` Worker serves the service worker (`/sw.js`) with `Cache-Control: no-cache` and the web app manifest (`/manifest.webmanifest`) with `application/manifest+json`, whatever the Static Assets defaults are (`packages/worker-play/src/pwa-assets.ts`). A path that names a page the build does not have answers with the player's one page, and a missing file with a 404 (`packages/worker-play/src/static-files.ts`), so neither the browser nor the service worker keeps HTML as a script of an earlier deployment. The web fonts (`/assets/*.woff2`) come straight from Static Assets without running the Worker (`runWorkerFirst` in `packages/worker-play/cloudflare.config.ts`): a first visit caches over two hundred of them, and requests to static assets are free where requests to the Worker are billed. Every other file passes through the Worker, which adds the cross-origin isolation headers the scripts and pages need. The service worker never caches the Worker's own routes (`/api/*`, `/__url-load-proxy`), so sign-in, player settings and the Scoreboard API always reach the Worker; it keeps the ffmpeg core from R2 once a transcode has loaded it, and the default SoundFont from R2 once a `.bmd` chart has loaded it.

Every response from the `play` Worker carries `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` (`packages/worker-play/src/cross-origin-isolation.ts`; the dev server sends the same), so the player is cross-origin isolated. Isolation makes the browser coarsen `performance.now()` and input event timestamps less (Chromium: 5 µs instead of 100 µs), so key presses are judged and recorded in replays more finely, and gives the BGA transcode `SharedArrayBuffer`. `credentialless` rather than `require-corp` keeps cross-origin resources that send no `Cross-Origin-Resource-Policy` (avatars on the providers' CDNs) loading, without cookies. Sign-in navigates the whole page, so `same-origin` opener isolation does not affect it. A browser without `credentialless` support (Safari) ignores the header and runs unisolated, as before.

The Registry's deployment, rollback and incident procedures are in [Registry operations](./registry-operations.md).

## 7. Monitoring

The Dashboard, Play, Scoreboard and Registry Workers keep their logs in Workers Logs and group their errors into [Workers Issues](https://developers.cloudflare.com/workers/observability/issues/) (`observability` in each `cloudflare.config.ts`). Nothing watches errors in the browser, or checks from outside that the hosts answer. Cloudflare emails the operator about the issues of the four production Workers (section 7.2).

### 7.1 What becomes an issue

Workers Issues takes each of these for a fault: an uncaught exception, a failed invocation, a `5xx` response, a log at the error level, and a log at any level that holds an `Error` or a stack trace. The code therefore logs in three ways:

| What happened                                                                                                    | How the code logs it                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A fault of ours, also when the page falls back and still answers                                                 | `console.error` with `loggableError(error)`, which keeps the stack and the causes            |
| A failure that is expected and passes by itself, such as Accounts not answering or a job attempt that is retried | `console.warn` with `errorReason(error)` in one line of text, which does not become an issue |
| A refusal of the request, such as a wrong upload or a missing sign-in                                            | Not at all: the `4xx` response says it                                                       |

Both functions are in `@be-music/service-auth-client/error-log`. They leave out the parameters of a failed query, which can be session tokens or email addresses. Never log a token, a secret, an email address, a request body or a URL a user gave.

Stack traces point to the TypeScript source. The build writes source maps next to each Worker's bundle because observability is on, and `cf deploy` uploads them with the Worker. They are not among the public assets, so do not set `build.sourcemap` in a `vite.config.ts`, which would also make them for the browser's files.

### 7.2 Where to look

- In the Cloudflare dashboard, open Workers & Pages, the Worker, then **Issues**. An issue shows its stack trace, the requests and logs around it and the Worker version it happened in. Cloudflare keeps the details of an occurrence for 7 days.
- From a terminal, `cf o11y issues list` lists the issues of the account. Run it outside the packages, with `CLOUDFLARE_ACCOUNT_ID` set.
- The Workers whose names end in `-preview` are the preview. Their issues send no email and can wait, but look at them before a release.
- An email comes when an issue first appears in a production Worker, and when one comes back after a day without it. Each Worker has an automation for both, and all of them use the notification policy `Workers Issues (production)`. They are set in the Cloudflare account, not in this repository: `cf o11y issues automations list` and `cf alerting policies list` show them. A new production Worker needs its own two.

### 7.3 When an issue appears

1. Check which Worker it is in, when it began and how often it happens. If it began with a deployment, compare the version in the issue with the last run of `.github/workflows/deploy.yml`.
2. Open the service as a user would. If users cannot sign in, play or submit scores and a deployment caused it, roll back first and look for the cause afterwards. [Operating Be-Music Registry](./registry-operations.md) has the Registry's rollback (section 3) and its incidents (section 6). The same commands roll back another Worker with its name in place of `registry`.
3. Find the line in the stack trace and reproduce the fault locally or on the preview. Fix it in a pull request to `devel`.
4. Once the fix is in production, set the issue to **Resolved**. It becomes active again if the fault returns. Set it to **Ignored** only if it is in the list below or is harmless for a reason you can state, because an ignored issue stays quiet however often it happens.

Some issues are expected. A `5xx` response cannot be kept out of the list as a log can:

| What the issue says                         | Meaning                                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `503` `intake-paused`                       | The Registry's intake is paused ([Operating Be-Music Registry](./registry-operations.md), section 4)                                           |
| `503` `accounts-unavailable`                | Accounts did not answer. A few at once pass by themselves; if they go on, look at the `dashboard` Worker                                       |
| `503` `sync-paused`                         | Settings sync is turned off in the `play` Worker                                                                                               |
| `502` from `/__url-load-proxy`              | The address a player asked Play to load did not answer                                                                                         |
| "There is no container instance" (Registry) | The container is starting or being replaced after a deployment. The job runs again; if jobs keep failing, see section 6.1 of the same document |

## 8. Notifications

The Registry and the Scoreboard tell people of what concerns them. Every notification is listed under the bell in the service's header and stays there for 90 days. The bell opens the latest ones in place, which marks them as read; scrolling the list loads older ones. It links to the page of the push settings, which holds the settings alone. An account can also have them pushed to a browser, which shows them while the page is closed. Each service keeps its own ([ADR 0080](./adr/0080-notifications-per-service.md)); `@be-music/service-notifications` holds the shared code. What each one tells of is in the [Registry specification](./registry-spec.md#38-notifications) and the [Scoreboard](./scoreboard.md#92-notifications).

- **Turning pushes on**: on the push settings page, once for each service and browser. A browser asks for permission only once, so the page first says what will arrive and how to stop it, and asks when the person goes on. It then offers a sample notification, which shows whether the device lets them appear, and says what to do when the browser blocks them. The bell's list mentions pushes until the person chooses “Not now” or the browser has an answer. An account gets pushes on up to 10 browsers of each service. Safari on iPhone and iPad offers them only after the site is added to the Home Screen and opened from there.
- **Choosing the kinds**: the account picks which kinds are pushed, for all its browsers at once. This changes the pushes alone: the bell lists every kind.
- **Delivery**: a Cron Trigger pushes what is due, every minute on the Registry and every five minutes on the Scoreboard. A notification that was read meanwhile is not pushed, and later events start a new one. Clicking a push marks that notification alone as read. When no browser was reached, two more attempts follow; a push a day late is not sent.
- **Signing out** of a service stops its pushes to that browser. An expired session does not, and neither does signing out on another service. Another account that turns pushes on in the same browser takes them over.

Pushes are signed with the Worker secret `VAPID_KEY`, a P-256 private key. Give each service and environment a key of its own. Without one, the bell works as usual and the page says that pushes are not available. This command makes a key and stores it, here for the Registry's preview; the value reaches neither the screen nor the shell history:

```bash
pnpm --filter @be-music/app-registry exec cf workers secrets update VAPID_KEY --worker registry-preview --type secret_text --text "$(node packages/service-notifications/scripts/generate-key.ts)"
```

Replacing a key ends every subscription made with it: people have to turn pushes on again. Do so only if the key leaked.

## Storage ownership

Accounts owns public profiles and avatars; all edits take place there. Scoreboard retains only its public ranking projection, player identity mappings and score data. See [ADR 0009](./adr/0009-accounts-profiles.md) for synchronization and the migration sequence.

| Worker                              | D1             | R2                                                                                                                                                                                          |
| ----------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scoreboard` / `scoreboard-preview` | Same as Worker | Same as Worker: replays, chart documents, share cards                                                                                                                                       |
| `play` / `play-preview`             | None           | Same as Worker: FFmpeg core, default SoundFont (`soundfont/`)                                                                                                                               |
| `registry` / `registry-preview`     | Same as Worker | `registry-staging` / `registry-staging-preview`: uploads before the scan; `registry-artifacts` / `registry-artifacts-preview`: blobs of drafts and releases, conversions and Bemuse exports |
| `dashboard` / `dashboard-preview`   | Same as Worker | `accounts` / `accounts-preview`: avatars                                                                                                                                                    |
| `donate` / `donate-preview`         | None           | None; financial data stays in its repository                                                                                                                                                |

The static public asset bucket is `assets`, served at `assets.be-music.app`. The deploy workflow uploads the FFmpeg core to `play` or `play-preview` when the bucket lacks the installed version (`cf:r2:sync`). It also builds the default SoundFont of `.bmd` charts and uploads it to the same buckets when the bucket does not hold the current one (`cf:r2:sync:soundfont`, [ADR 0057](./adr/0057-bmd-synthesis.md)); its API token needs write access to them. `pnpm --filter @be-music/app-play run cf:r2:push:soundfont` (and `:preview`) uploads it by hand, as `cf:r2:push` does the FFmpeg core.
