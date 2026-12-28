# @be-music/app-dashboard

## 0.5.0

### Minor Changes

- bc1dec6: The top page of be-music.app introduces Be-Music and its services, Play, Scoreboard and Registry, to everyone in Japanese and English, with what the Registry offers to players and to authors side by side. It highlights playing in the browser and frames its screenshots with browser controls that match macOS, Windows and mobile browsers. The Dashboard moves from the top page to `/dashboard`, and the pages of this host carry the Be-Music icon.
  
  Donation links are hidden in preview as well as in production.
- 7049292: Show a signed-in account's activity on the Dashboard, read in the browser so the page still renders when a service does not answer. A summary that fails to load says where to check the records instead.
  
  - Play history: plays, plays this week, charts played, play time and the last play on the Scoreboard. An account without plays gets first steps.
  - Library and releases: the Registry library and its updates of the week, and what the account publishes: releases, packages and drafts, with the drafts to fix, failed jobs and open reports that need attention.
- f8676ca: Fix signing in or out on one Be-Music host leaving the others as they were: Accounts writes its sign-in state to a cookie on the site's domain (`SHARED_SIGN_IN_DOMAIN`), so the services follow a sign-in or sign-out made here, and a sign-out on a service ends the Accounts session on its next request.

### Patch Changes

- 526655b: Separate sign-up from sign-in: two tabs, at `/sign-up` and `/sign-in`, each offer a passkey, Google and Discord, in a column of their own on wide screens. Guest access is available under both, with a note that a guest account works only in this browser until a sign-in method is added. Home page calls to action open sign-up, and service sign-in links open sign-in.
  
  Profile setup shows the display name first and groups the handle and avatar under optional settings, with a live preview next to it on wider screens. Uploading an avatar preserves unsaved edits. On the final screen a guest can add a sign-in method, and an account goes on to Play, Scoreboard, Registry or the Dashboard, or returns to the service that requested sign-in.
- e290bed: Keep the Be-Music Dashboard title in the header of the account page (`/account`), where it changed to Be-Music Accounts on the way from the Dashboard.
- 85a19d8: The header shows only the avatar, or a user icon for an account without one, with the handle in a tooltip on it. The avatar opens a menu with your Scoreboard page, Account settings and Sign out, and with a link to the Dashboard on the pages outside it, instead of going straight to Account settings. The Accounts pages offer Account settings and Sign out.
- fe1010d: An avatar went missing in Be-Music Play after its owner changed their handle: the Scoreboard keeps the avatar address it read at sign-in, and Accounts answered the old handle's address with 404. Accounts now redirects a former handle's avatar to the current one, and serves avatars with `Cross-Origin-Resource-Policy: cross-origin` so the cross-origin isolated player can show them in every browser.
- 3de02e5: Update Better Auth to 1.7.32, a set of session, cookie and sign-in fixes.
- 3edbb1a: Fix a page opened while another tab was signing in showing up signed out, or a sign-in in one tab failing because another tab started one: each sign-in now keeps its transaction in its own cookie, and a silent sign-in pauses the next ones for a minute only after it fails, not while it runs.
- 2d4942d: Link the Registry from the footer of the Dashboard and Accounts pages instead of Accounts, using the Registry this deployment configures.
- 50a442b: Let Be-Music Play renew an ended session in a hidden frame, so a player left open can go on submitting its plays to the Scoreboard.
- 4e8571a: Fix guest accounts: keeping one with a passkey, Google or Discord now replaces its session, so the other services stop showing the guest at once; a guest older than a day can register a passkey; and a guest who signs in to another account from a service gets the sign-in page instead of returning as the same guest. When signing up with a passkey creates no passkey, the welcome says so.
- e953cb2: Make every Accounts cookie host-only: the names now carry the `__Host-` prefix instead of `__Secure-`, so no subdomain of the site can overwrite one. The rename signs every account out once.
- ec63383: Show the footer's build time on the Dashboard in the viewer's time zone instead of UTC.
- 4e8571a: Fix signing in failing with `invalid_signature` after ten minutes on the sign-in page or the welcome.
- 7ee3e39: Open the Dashboard and the Accounts pages with a malformed language cookie, which failed every page until the cookie was cleared.
  
  - Answer 404 for a profile address with a malformed percent-escape instead of an error.
  - Answer `HEAD` on the top page, the Dashboard and their files as `GET` is answered. It returned 404.
- cde0762: Accounts issues access tokens for the Registry's API as a resource of its own (`REGISTRY_API_AUDIENCE`), next to the Scoreboard's: signing in to the Registry asks for a token bound to the Registry, and neither service accepts a token issued for the other.
- aa7c27e: The Dashboard and Accounts pages link their stylesheet instead of inlining it: every page was about 240 KB of CSS, and browsers now keep the file, which is named after its content hash, for a year.
- 05c2ef2: Serve the sign-in page at `/sign-in` instead of `/login`, matching the wording on the page. `/login` redirects there with its query, so old links and sign-ins already under way keep working.
- 8cb446c: Switch services from the Dashboard and Accounts headers.
- 3eecace: An account without an uploaded avatar now gets a turntable drawn from its ID instead of a 5 by 5 grid.
- 087d4e1: The welcome page's `next` path, where a new account goes after setting its profile, is refused when a browser would read it as another site's address.
- 7aa4c92: Account settings explain where your name appears, check handle availability as you type and show how many passkeys you have. Linked Google and Discord accounts show as disabled buttons with the provider logo and a linked label. Guests see how to keep their account before signing out.
  
  The profile and welcome forms use Basecoat fields with labels tied to their inputs, and the links under "Open with this account" are blue like the other body links.
- Updated dependencies: `@be-music/service-auth-client@0.3.0`, `@be-music/service-avatar@0.2.0`, `@be-music/service-web-theme@0.7.0`, `@be-music/shared-utils@0.9.0`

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
