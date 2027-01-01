[Japanese version](./README.ja.md)

# @be-music/service-auth-client

Server-side OIDC relying-party code shared by the Be-Music apps. See [Services](../../docs/services.md) and [ADR 0008](../../docs/adr/0008-accounts-oidc.md).

Configure `AUTH_ISSUER`, `PUBLIC_ORIGIN`, `OIDC_CLIENT_ID`, `API_AUDIENCE` and a separate `SESSION_SECRET` of at least 32 random characters. Origins and issuers must use HTTPS. Register exactly `PUBLIC_ORIGIN/api/auth/callback` at Accounts. The issuer includes `/api/auth`.

- `handleAuth`: local sign-in, callback, session inspection, account-management link and POST sign-out routes under `/api/auth/`, plus automatic SSO on top-level browser document requests.
- `readSession`: decrypt the app's host-only session, returning server-only identity and access-token data.
- `readAccess`: validate the configured issuer's resource-bound API bearer token and required scope. It returns `null` for a token that is not valid, and throws `IssuerUnavailableError` when the issuer's metadata or keys cannot be read.
- `returnPath`: constrain return destinations to local paths.
- `SIGN_IN_SCOPES` and `API_SCOPE` (`@be-music/service-auth-client/scopes`): the scopes every sign-in asks for, which Accounts allows, and the one `readAccess` requires. A service that asks for a new scope is refused until Accounts runs with it, so deploy the Dashboard first.

Never include `accessToken` in a browser response. Cookie-authenticated writes require an exact same-origin Origin check; service-to-service requests use Bearer credentials. Each app uses its own secret, and production and preview use different issuers/secrets.

Run `pnpm test --project @be-music/service-auth-client --project @be-music/app-dashboard` from the root for the boundaries and real-provider cross-domain flow. Run `pnpm --filter @be-music/service-auth-client bench` for exported helper benchmarks.

Call `handleAuth` before serving HTML, and configure Static Assets to run the Worker first for those pages. With no app session, a browser navigation tries Accounts using OIDC `prompt=none`. An existing Accounts session creates the app session without another click. Missing Accounts sessions return to the original public page; unsuccessful checks back off for 60 seconds. Each sign-in keeps its transaction in its own cookie, named by its state, so sign-ins in several tabs at once do not undo each other, and a check that is still running does not hold back a navigation in another tab. Explicit app sign-out suppresses automatic sign-in for one day, while manual sign-in remains available. With `SHARED_SIGN_IN_DOMAIN`, the site domain's cookie (`@be-music/service-auth-client/shared-sign-in`) carries the sign-in state Accounts and the services share: a session made under another Accounts sign-in, or before a sign-out on any host, no longer counts; a sign-in on another host ends the pause at once; and sign-out writes `signed-out` to it, so every host signs out (docs/adr/0050-shared-sign-in-state.md). API requests, assets, embeds and prefetches never start automatic SSO. Top-level redirects work across unrelated domains without third-party cookies.
