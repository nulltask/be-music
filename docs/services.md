[Japanese version](./services.ja.md)

# Services and environments

> Status: Dashboard, Accounts, Player, Scoreboard and Donate have production and preview deployments. Accounts runs in the Dashboard Worker on the Dashboard host, owns authentication and issues OIDC identities; app cookies are host-only. Registry and Editor remain planned.

## 1. Services

Be-Music is split into one Worker per service, each on its own subdomain. Every service signs in with the same
Be-Music account.

| Service    | Production host           | What it does                                                                                               |
| ---------- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Dashboard  | `be-music.app`            | The signed-in user's home, linking to every service                                                        |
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
  B[other branches] --> BV[preview versions<br/>*.be-music.workers.dev]
```

- **Branch preview URLs** are not registered OIDC clients. Authentication is supported at the fixed production and preview origins; register another exact client/callback explicitly to add a deployment.
- **Third-party services** have separate preview credentials: their own Discord and Google OAuth applications, and
  Stripe test-mode keys for `donate-preview`. Discord's redirect URI is
  `https://be-music.app/api/auth/callback/discord` in production and
  `https://preview.be-music.app/api/auth/callback/discord` in preview. Google's redirect URI is
  `https://be-music.app/api/auth/callback/google` in production and
  `https://preview.be-music.app/api/auth/callback/google` in preview.
- **Visibility**: preview hosts are kept out of search engines and sit behind Cloudflare Access (section 2.1).
- **Certificates**: hosts two levels below `be-music.app` (`play.preview.be-music.app`) are not covered by the zone's
  universal certificate (`*.be-music.app`). Worker custom domains issue one certificate per hostname; check this on the
  first preview host.

### 2.1 Preview access

Only allowed people can open the preview. One Cloudflare Access application covers `preview.be-music.app` and
`*.preview.be-music.app`; its policy allows a list of email addresses, signed in with GitHub. Production stays public.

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
- **No other way in**: `play-preview`, `scoreboard-preview` and `dashboard-preview` turn off `workers.dev` and
  version preview URLs, so they answer only on their custom domains.
- **The web app manifest** is requested with credentials (`crossorigin="use-credentials"`), so the Player still
  installs behind Access.
- **Setting it up**: `scripts/cloudflare/access.ts` defines the application and policy, and
  `node scripts/cloudflare/access-apply.ts` prints them; `--apply` creates or updates them. It reads
  `CLOUDFLARE_ACCOUNT_ID`, `SITE_DOMAIN`, `CLOUDFLARE_API_TOKEN` (Access: Apps and Policies Edit; Access: Organizations, Identity
  Providers, and Groups Read) and `ACCESS_ALLOWED_EMAILS` from the environment or `.env.cloudflare`. The addresses are
  personal data and stay out of the repository; the rest of the configuration is not secret. Add the GitHub identity
  provider in Zero Trust (Settings → Authentication) once before the first run.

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
- **Sessions and sign-out**: each app has a separate encrypted `__Host-be-music.session` cookie, valid for at most 10 minutes and never longer than its tokens. Tokens stay in HttpOnly cookies and server-side requests; browser session endpoints expose identity only. There are no refresh tokens. Once an app session expires, use Sign in again; Accounts normally completes the redirect without another credential prompt. App sign-out clears that app's cookie. Accounts sign-out ends SSO; existing app sessions can remain valid for up to 10 minutes. Immediate global logout is not implemented.
- **Redirect URIs** are registered per client and matched exactly, including in preview. Clients use authorization code + S256 PKCE, `state`, `nonce`, issuer/audience checks and signed ID-token verification. Public first-party clients have no client secret and cannot register other clients. APIs accept resource-bound access tokens with the `be-music:api` scope, not ID tokens.

### Welcome after sign-up

A new account is welcomed once, on Accounts' `/welcome`, before it goes back to where the sign-up started. The welcome has three steps, and each can be left for later:

1. **Profile**: the display name (the placeholder `Anonymous` / `Player` is left out of the field), the handle, checked as it is typed (`GET /api/profile/handle`), and the avatar.
2. **Keep the account** (guests only): what a guest cannot do (sign in on other devices, appear in rankings), and a passkey, Google or Discord to keep it.
3. **Done**: back to the app that asked for the sign-in, or on to Play, the Scoreboard or the Dashboard.

```mermaid
flowchart LR
  signUp[Sign-up] --> check{welcomed?}
  check -->|no| profile[Profile]
  profile --> guest{guest?}
  guest -->|yes| keep[Keep the account]
  guest -->|no| finish[Done]
  keep --> finish
  finish --> back[Back to the app]
  check -->|yes| back
```

- **Who sees it**: a profile whose `onboarded_at` is empty. Reaching the last step, or leaving it for later there, records the time (`POST /api/profile/onboarded`). Profiles that existed before the welcome count as welcomed (migration `0003`).
- **Keeping a guest account** welcomes it again: the placeholder name `Anonymous` becomes `Player`, as the Scoreboard renames it, and `onboarded_at` is cleared so the player can name the account they now keep (`onAccountKept`).
- **Where it comes in**: the sign-in page script sends a new account to `/welcome` before it continues the app's sign-in request (`oauth_query`), so the authorization code is made only afterwards; `/account` and the Dashboard's `/` redirect there too. `next` is a path on this host only.
- **Start with a passkey** on the sign-in page makes a guest account and registers a passkey for it at once, so a passkey can start an account without a guest step the player sees.

### Desktop sign-in

The desktop app ([`@be-music/app-desktop`](../packages/app-desktop/README.md)) shows the player in an Electron window, and identity providers such as Google refuse to sign in from an embedded browser. So the app signs in in the default browser and then takes an Accounts session of its own. A session of its own is needed because the player's session lasts at most 10 minutes and renews through Accounts' session in the same window.

```mermaid
sequenceDiagram
  participant W as App window
  participant B as Default browser
  participant A as Accounts
  W->>W: player sign-in reaches /login
  W->>B: open /desktop/sign-in (state, challenge)
  B->>A: sign in if needed
  A->>B: single-use code
  B->>W: be-music-play://sign-in (code, state)
  W->>A: redeem code with verifier
  A->>W: new Accounts session cookie
  W->>W: player sign-in again
```

- **Start**: when the window's navigation reaches Accounts' `/login`, the app stops it and opens `/desktop/sign-in?state=…&challenge=…` in the default browser. The challenge is the S256 hash of a verifier the app keeps in memory, as in PKCE. When the player's Google or Discord button started the sign-in, the login URL's `sign_in_method` goes along, and the browser's login page starts that provider.
- **Browser**: a signed-out browser goes to `/login?next=…` and comes back, through the welcome for a new account. `/desktop/sign-in` then issues a code (`createDesktopSignInCode`, server only) that lasts 3 minutes, and opens `be-music-play://sign-in?code=…&state=…`.
- **Redeem**: the app accepts only the `state` it is waiting for, within 10 minutes, and posts the code and verifier to `POST /api/auth/desktop-sign-in/redeem`, with Accounts' origin as `Origin`: the window's session can hold Accounts cookies from the player's sign-in redirects, and Better Auth refuses a POST with cookies but no trusted origin. The first redemption spends the code, right or wrong. Accounts checks the verifier against the challenge and creates a new session for the same user in the app's cookie store; the browser's session stays apart, so signing out in the browser leaves the app signed in.
- **Why the verifier**: another app that registers the same URL scheme could intercept the code, but cannot redeem it without the verifier, which never leaves the desktop app.
- **Then**: the window runs the player's sign-in again. Accounts now has a session there, so it completes without a page, and later silent renewals work in the window as in a browser.
- **Sign-out**: signing out of the player also ends the app's Accounts session (`POST /api/auth/sign-out` to Accounts). No Accounts page shows in the window, so without it the next sign-in would pick the same account again without asking.

### 3.1 Identity ownership and migration

Accounts has its own D1 (`dashboard` / `dashboard-preview`) for users, provider links, passkeys, sessions, signing keys and OAuth client state. It never calls the Scoreboard during login.

The Scoreboard owns public profiles and scores. `oidc_identity` maps `(issuer, subject)` to its local player ID. A verified token creates the local mirror/profile lazily; email is never a linking key. Existing mappings keep the original player IDs and score ownership. Signed guest-link claims let the Scoreboard transfer guest plays idempotently when an account is linked, without giving Accounts access to score tables.

When Accounts moved into the Dashboard Worker, its database was recreated empty and the one-time identity and profile migration scripts were removed ([ADR 0039](./adr/0039-accounts-in-dashboard.md)). Scoreboard mappings under the former issuer `https://accounts.be-music.app/api/auth` no longer match any account.

`legacy-auth.ts` is confined to localhost tests/development. Public deployments fail closed without OIDC configuration and cannot accept the old shared session cookie.

## 4. User content

- Files users upload to the Registry (BMS, audio, images) are served from a separate registrable domain, never from a
  subdomain of `be-music.app`, so uploaded content cannot reach the services' cookies or pages.
- Public files may be served from a public bucket. Private and unlisted files are served through short-lived signed
  URLs.
- The Registry needs terms of use, a takedown request channel and reporting before it accepts uploads, since BMS often
  uses third-party music.

## 5. Self-hosting

The source is public, and an instance may run its services on any hosts. Everything the official instance pins is
configuration:

| Setting               | Meaning                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`       | The service's own origin; callback URLs derive from it                 |
| `AUTH_ISSUER`         | Exact issuer, e.g. `https://example.com/api/auth`                      |
| `OIDC_CLIENT_ID`      | Registered public PKCE client ID                                       |
| `SESSION_SECRET`      | A separate random secret of at least 32 characters per app/environment |
| `API_AUDIENCE`        | Exact protected API resource URI                                       |
| `OIDC_CLIENTS`        | Accounts JSON map of client ID to exact app origin                     |
| `PASSKEY_RP_ID`       | Accounts only; the relying party ID, e.g. the Dashboard host           |
| `USER_CONTENT_ORIGIN` | Registry only; where uploaded files are served from                    |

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

| Service    | Today                                                                                  |
| ---------- | -------------------------------------------------------------------------------------- |
| Dashboard  | `dashboard` / `dashboard-preview`, a temporary page showing the session and links      |
| Accounts   | Part of `dashboard` / `dashboard-preview`: the OIDC provider and its D1                |
| Player     | `play` / `play-preview` (`packages/worker-play`, serving `@be-music/app-play`'s build) |
| Scoreboard | `scoreboard` / `scoreboard-preview`, pages at the root of its host                     |
| Donate     | `donate` / `donate-preview`, OIDC login and public financial data                      |

The monorepo Workers deploy with `cf` from `cloudflare.config.ts`; Donate uses Wrangler in its private content repository. `.github/workflows/deploy.yml` deploys `main` to
production and `devel` to the preview. All of them run in the Be-Music Cloudflare account, which bills only Be-Music.
Its `workers.dev` subdomain is `be-music.workers.dev`.

The account ID and the D1 database IDs are not in the repository. `cloudflare.config.ts` and the `db:migrate:*` scripts read `CLOUDFLARE_ACCOUNT_ID`, `DASHBOARD_D1_PREVIEW_ID`, `DASHBOARD_D1_PRODUCTION_ID`, `SCOREBOARD_D1_PREVIEW_ID` and `SCOREBOARD_D1_PRODUCTION_ID` from the environment (`scripts/cloudflare/env.ts`). So do where the services answer and where the Workers run, so another operator can deploy Be-Music to their own account, with or without a domain of their own. `SITE_DOMAIN` is the production domain (`be-music.app`), whose zone must be in the account: the Dashboard runs on it, every other service on a subdomain, and the preview under `preview.<SITE_DOMAIN>`. Without a domain, `WORKERS_DEV_SUBDOMAIN` is the account's `workers.dev` subdomain and each Worker answers on `<worker>.<subdomain>.workers.dev` (`dashboard`, `play`, `scoreboard`, and `dashboard-preview` and so on for the preview); the preview is then public unless Access is turned on for each Worker's `workers.dev` route. `WORKER_PLACEMENT_REGION` (`aws:ap-northeast-1`) pins the Scoreboard and Dashboard Workers to the cloud region of their D1 primaries, and leaving it empty runs them next to the visitor. The deploy workflow sets the IDs from GitHub secrets and the rest from GitHub variables of the same names; to deploy from a machine, copy `.env.cloudflare.example` to the git-ignored `.env.cloudflare` and fill it in. A deploy or a remote migration without them fails rather than using whichever account `cf` is signed in to (only one of `SITE_DOMAIN` and `WORKERS_DEV_SUBDOMAIN` is needed, and `WORKER_PLACEMENT_REGION` is optional); `cf dev` and `--local` migrations run without them and link the official `be-music.app` hosts.

The services link to each other through the origins their bindings carry, not by guessing from their own host, because `workers.dev` hosts share no parent domain: the Dashboard and Accounts use `PLAY_ORIGIN`, `SCOREBOARD_ORIGIN` and `OIDC_CLIENTS`, and the Scoreboard uses `AUTH_ISSUER` and `PLAY_ORIGIN`. One Player build serves every deployment, so the `play` Worker writes the origins into each page it serves as a `<meta name="be-music-service-origins">` element (`packages/worker-play/src/service-origins.ts`), and `PLAY_ENVIRONMENT` gives the preview its title on any host. A page without them, such as one from a local dev server, derives its siblings from its host and falls back to `be-music.app`.

The Player is an installable web app with a service worker ([player-browser.md](./player-browser.md#installing-the-player)). The `play` Worker serves the service worker (`/sw.js`) with `Cache-Control: no-cache` and the web app manifest (`/manifest.webmanifest`) with `application/manifest+json`, whatever the Static Assets defaults are (`packages/worker-play/src/pwa-assets.ts`). The service worker never caches the Worker's own routes (`/api/*`, `/__url-load-proxy`), so sign-in, player settings and the Scoreboard API always reach the Worker; it keeps the ffmpeg core from R2 once a transcode has loaded it.

Every response from the `play` Worker carries `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` (`packages/worker-play/src/cross-origin-isolation.ts`; the dev server sends the same), so the player is cross-origin isolated. Isolation makes the browser coarsen `performance.now()` and input event timestamps less (Chromium: 5 µs instead of 100 µs), so key presses are judged and recorded in replays more finely, and gives the BGA transcode `SharedArrayBuffer`. `credentialless` rather than `require-corp` keeps cross-origin resources that send no `Cross-Origin-Resource-Policy` (Google Fonts, avatars on the providers' CDNs) loading, without cookies. Sign-in navigates the whole page, so `same-origin` opener isolation does not affect it. A browser without `credentialless` support (Safari) ignores the header and runs unisolated, as before.

## Storage ownership

Accounts owns public profiles and avatars; all edits take place there. Scoreboard retains only its public ranking projection, player identity mappings and score data. See [ADR 0009](./adr/0009-accounts-profiles.md) for synchronization and the migration sequence.

| Worker                              | D1             | R2                                                    |
| ----------------------------------- | -------------- | ----------------------------------------------------- |
| `scoreboard` / `scoreboard-preview` | Same as Worker | Same as Worker: replays, chart documents, share cards |
| `play` / `play-preview`             | None           | Same as Worker: FFmpeg core                           |
| `dashboard` / `dashboard-preview`   | Same as Worker | `accounts` / `accounts-preview`: avatars              |
| `donate` / `donate-preview`         | None           | None; financial data stays in its repository          |

The static public asset bucket is `assets`, served at `assets.be-music.app`. The FFmpeg upload script defaults to `play`; `pnpm --filter @be-music/app-play run cf:r2:push:preview` updates `play-preview` separately.
