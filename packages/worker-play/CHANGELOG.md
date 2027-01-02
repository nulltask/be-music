# @be-music/worker-play

## 0.4.0

### Minor Changes

- f4b8601: Links to the player now have a link preview with a title, a description and a picture. A link that opens a Release, a Course or a replay shows the picture the Registry or the Scoreboard draws for it.

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.22.0`

## 0.3.9

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.7`

## 0.3.8

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.6`

## 0.3.7

### Patch Changes

- 63495e8: Serve the web fonts straight from Static Assets instead of through the Worker. A first visit fetches over two hundred of them for offline use, and each one counted as a billed Worker request.
- Updated dependencies: `@be-music/app-play@0.21.5`

## 0.3.6

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.4`

## 0.3.5

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.3`

## 0.3.4

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.2`

## 0.3.3

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.21.1`

## 0.3.2

### Patch Changes

- 4c12516: Errors and `5xx` responses are now grouped in Workers Issues, and the log says why Accounts did not name the linked guests.
- Updated dependencies: `@be-music/app-play@0.21.0`, `@be-music/service-auth-client@0.5.0`

## 0.3.1

### Patch Changes

- 6049da1: The settings and library choices a guest synced can now reach the account the guest was merged into. `/api/linked-guests` names the guests of the session's account as Accounts gives them and says which have a copy here, and `/api/linked-guests/:subject` reads and deletes the copies of one of them, only where Accounts names that guest.
- 3a8e154: A file the player's build does not have, such as a script of an earlier deployment, is answered with a 404 instead of the player's page and status 200. The browser and the service worker stored that page as the script, so an installed player could be left with a copy that did not start. Paths that name a page still answer with the player.
- b533aa6: Take a player's settings, and an account's library preferences, up to 1 MiB instead of 64 KiB, which about 580 favourites or hidden charts filled. Every save after that was refused.
- Updated dependencies: `@be-music/app-play@0.20.0`, `@be-music/service-auth-client@0.4.0`

## 0.3.0

### Minor Changes

- 5147e17: Serve the default SoundFont of KaleidBeat `.bmd` charts from R2 at `/soundfont/`, cached as immutable.
- fd98b2e: Store library preferences separately for each account and reject stale updates with a revision check and conditional writes. A deployment can pause their sync with `LIBRARY_PREFERENCES_SYNC=off`, without changing stored revisions or interrupting Options saves.

### Patch Changes

- bee8a09: Fix a page opened while another tab was signing in showing up signed out, or a sign-in in one tab failing because another tab started one: each sign-in now keeps its transaction in its own cookie, and a silent sign-in pauses the next ones for a minute only after it fails, not while it runs.
- 562abba: Serve each version of the ffmpeg.wasm core from its own path, `/ffmpeg-core/<version>/`, so an update is never answered from a cache of the earlier core. The earlier paths still answer for pages opened before the update.
- 895ed3d: Keep settings for each signed-in player and the guest separate when Be-Music Play sends its library owner. Reject requests from a page whose session has changed.
  
  Check the page owner before forwarding subscription reads and writes to the Scoreboard.
- 077b370: Serve preview avatars through the Accounts and Scoreboard service bindings. Keep avatar redirects on the player origin without forwarding browser credentials to either service.
- de4ac02: Keep the preview out of search engines: every response carries `X-Robots-Tag: noindex`, because the embed and its assets are open without Cloudflare Access.
- 1cf55b8: The proxy for charts, tables and archives on other sites answers with `x-content-type-options: nosniff` and `content-security-policy: default-src 'none'; sandbox`, its errors included, so nothing it passes on runs as a page or a script of the player's origin. It names the upstream type only for archives, JSON, plain text, sounds, images and videos, and answers everything else as `application/octet-stream`.
- 895ed3d: Check each archive proxy destination, including redirects. Reject private hosts and credential-bearing URLs, drop validators on cross-origin redirects and omit upstream details from error responses.
- 25ebe7a: Pass the Registry's origin to the player (`REGISTRY_ORIGIN`), so it reads catalogs from the Registry of its own environment.
- b162148: Serve `/session-renewed`, the empty page where the player's hidden frame lands after renewing its session.
- 5609668: Reject stale account settings writes that include the last synchronized timestamp so Play can retry concurrent edits.
- e205fa4: Fix signing in or out on another Be-Music host not reaching this one: it now shares the sign-in state on the site's domain, so it signs in on its next page after a sign-in elsewhere, signs out with any other host, and signing out here signs every host out, Accounts included.
- 083a35f: Fix the player's page answering with a JSON error when a silent sign-in failed: the page now shows signed out.
- Updated dependencies: `@be-music/app-play@0.19.0`, `@be-music/service-auth-client@0.3.0`

## 0.2.0

### Minor Changes

- 64bae41: The Worker writes the sibling services' origins into each page it serves and titles the preview from the new `PLAY_ENVIRONMENT` binding, so the player links the right services and says Preview on workers.dev too. `cloudflare.config.ts` reads the domain or the workers.dev subdomain from `SITE_DOMAIN` and `WORKERS_DEV_SUBDOMAIN`, so another operator can deploy it without a domain of their own.

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.18.0`, `@be-music/service-auth-client@0.2.1`

## 0.1.10

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.17.0`

## 0.1.9

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.16.0`

## 0.1.8

### Patch Changes

- Updated dependencies: `@be-music/app-play@0.15.0`

## 0.1.7

### Patch Changes

- 1b42f04: Serve the player cross-origin isolated and sign in with Accounts on the Dashboard host.
  
  - The Player Worker serves every response with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`, so the player is cross-origin isolated: key presses are timestamped and recorded in replays more finely (Chromium: 5 µs instead of 100 µs), and the BGA transcode can encode with WebCodecs over `SharedArrayBuffer`.
  - The preview Worker serves the player page and its web app manifest as "Be-Music Play (Preview)", so an installed preview player's window tells itself apart from production.
  - Play signs in with the Accounts issuer on the Dashboard host (`https://be-music.app/api/auth`), where Accounts now runs.

## 0.1.6

### Patch Changes

- b8c1b0e: Serve `/sw.js` with `Cache-Control: no-cache` so browsers can detect player updates, and serve `/manifest.webmanifest` with the web app manifest content type instead of relying on Static Assets defaults.

## 0.1.5

### Patch Changes

- e297e18: Player settings stored in R2 are gzip-compressed. A plain JSON object written earlier still loads.
- a35d409: Old local saves are ignored: a stored player-settings document is written as version 0, and any other version is treated as absent.
- Updated dependencies: `@be-music/service-auth-client@0.2.0`

## 0.1.4

### Patch Changes

- c3ed85d: `/__url-load-proxy` now answers a `HEAD` request with the archive's `Content-Length` (unless it travels compressed), so the embed can show the download size before downloading.

## 0.1.3

### Patch Changes

- 14b09f5: An embed `?track=` or player `?music=` archive from another origin was downloaded in full on every load, because `/__url-load-proxy` answered `no-store` and dropped the host's validators. The proxy now answers `no-cache` and passes `ETag` / `Last-Modified` and the browser's `If-None-Match` / `If-Modified-Since` through, so an unchanged archive comes back as a 304 from the browser's cache.

## 0.1.2

### Patch Changes

- 61ba600: Keep a browser's Debug Menu settings in R2, addressed by a server-set device cookie that Safari's seven-day storage cap does not delete. Preserve edit revisions independently of the server clock, use conditional writes to reject stale updates, and retain reset revisions without settings values.
- Updated dependencies: `@be-music/service-auth-client@0.1.2`

## 0.1.1

### Patch Changes

- 567d9fc: Run browser page requests through the Worker so an existing Accounts login automatically signs the visitor into Play.
  
  Rename the package from `@be-music/play` to `@be-music/worker-play` to identify its role consistently. Update imports and package filters to the new name.
- Updated dependencies: `@be-music/service-auth-client@0.1.1`

## 0.1.0

### Minor Changes

- dfc7a17: Provide the Play Worker on separate production and preview hosts, serving the browser player and FFmpeg files from its environment's own storage.
  
  - Sign in through Accounts OIDC with host-only sessions.
  - Forward Scoreboard API requests through a Service Binding, replacing browser credentials with the server-held resource token.
  - Link ranking pages to the Scoreboard host of the same environment.
  
  The Worker serves player assets and API forwarding; Scoreboard pages are served by Scoreboard itself.

### Patch Changes

- Updated dependencies: `@be-music/service-auth-client@0.1.0`
