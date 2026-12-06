# @be-music/app-dashboard

## 0.4.0

### Minor Changes

- 01ee45a: The Dashboard and Accounts footers link the Play and Scoreboard origins the Worker configures and the Dashboard's own origin, instead of deriving them from the host. `cloudflare.config.ts` reads the domain or the workers.dev subdomain and the placement region from `SITE_DOMAIN`, `WORKERS_DEV_SUBDOMAIN` and `WORKER_PLACEMENT_REGION`, so another operator can deploy it without a domain of their own.

### Patch Changes

- e64cb68: The Dashboard and Accounts link to the Scoreboard at `scoreboard.be-music.app` instead of the Leaderboard, and register its OIDC client as `scoreboard`. Accounts moves its API resource and each client's grant to the configured `API_AUDIENCE` when it changes, so sign-in reaches the Scoreboard's API at its new address. The handles `leaderboard` and `scoreboard` are both reserved.
- 2b22546: Update better-auth to 1.7.29, which fixes verification hooks, OTP resends and the OAuth provider's resource endpoints.
- Updated dependencies: `@be-music/service-web-theme@0.6.0`, `@be-music/service-auth-client@0.2.1`

## 0.3.2

### Patch Changes

- Updated dependencies: `@be-music/service-avatar@0.1.0`, `@be-music/shared-utils@0.8.1`

## 0.3.1

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.8.0`

## 0.3.0

### Minor Changes

- 2fcf609: A new account is welcomed once after it signs up, on `/welcome`, before it goes back to where the sign-up started: it names the account (display name, handle checked as it is typed, avatar), a guest learns what keeping the account gives and keeps it with a passkey, Google or Discord, and it goes on to the app, Play, the Scoreboard or the Dashboard. Every step can wait. The sign-in page gains "Start with a passkey", which makes an account and its passkey in one go, and a guest who keeps the account is renamed from `Anonymous` to `Player` on Accounts too and welcomed again to name it. Run migration `0003_profile_onboarding.sql`; profiles that exist count as welcomed.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.5.0`

## 0.2.0

### Minor Changes

- b46629e: Run Accounts in the Dashboard.
  
  - The Dashboard now runs Accounts: sign-in, passkeys, Google and Discord, profiles, avatars and the `/login` and `/account` pages are served from `be-music.app`, and the OIDC issuer is `https://be-music.app/api/auth`. The Dashboard reads the Accounts session directly instead of signing in as an OIDC client, and its sign-out form ends that session. Accounts starts from an empty database, so every user signs in again.
  - The profile page's avatar preview is round, matching the avatar everywhere else, instead of a rounded square.
  - Call guest accounts guests, and treat an account as kept once Google or Discord is linked, as with a passkey.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.4.1`

## 0.1.5

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.4.0`

## 0.1.4

### Patch Changes

- 7b7bd1e: The dashboard footer spells the product name Be-Music.

## 0.1.3

### Patch Changes

- de3e70e: The dashboard’s play card writes bmson in lowercase, matching the format name.
- e90a500: The Dashboard header shows a Beta badge beside Be-Music Dashboard, and the footer says Public Beta and that data may be deleted without notice, in the language of the page.
- Updated dependencies: `@be-music/service-auth-client@0.2.0`, `@be-music/service-web-theme@0.3.1`

## 0.1.2

### Patch Changes

- cf6ed23: Dashboard pages use the shared service header (who is signed in, a link to Play, the viewer's language) and footer, and Basecoat cards and buttons, the same components as the Scoreboard. The be-music label and the preview Donate link stay in this site's own footer row.
- Updated dependencies: `@be-music/service-web-theme@0.3.0`, `@be-music/service-auth-client@0.1.2`

## 0.1.1

### Patch Changes

- 7a10f67: Display the fixed build timestamp and source revision in the service footer.
  
  Rename the package from `@be-music/dashboard` to `@be-music/app-dashboard` to identify its role consistently. Update imports and package filters to the new name.
- Updated dependencies: `@be-music/service-auth-client@0.1.1`, `@be-music/service-web-theme@0.2.0`

## 0.1.0

### Minor Changes

- 8a051a5: Provide the Dashboard service at the environment's root domain with account status and links to Play, Scoreboard and account management.
  
  - Sign in through Accounts OIDC using a host-only session.
  - Retrieve the current public profile directly from Accounts through a Service Binding or HTTPS, without creating a Scoreboard player.
  - Support Japanese and English with responsive styling shared with Scoreboard.
  - Hide donation links in production and keep the link discreetly in the preview footer.

### Patch Changes

- Updated dependencies: `@be-music/service-auth-client@0.1.0`, `@be-music/service-web-theme@0.1.0`
