[日本語版](./0050-shared-sign-in-state.ja.md)

# Share the sign-in state across the site in one cookie

## Context

Accounts and every service keep a session of their own, each in a host-only cookie ([ADR 0048](./0048-user-content-subdomain.md)), and a service session lasts at most 10 minutes. Signing in or out therefore stayed on one host:

- After a sign-in on one host, another host signed in silently only on its next page, and not at all for a day after its own sign-out or for a minute after a failed attempt.
- A sign-out on a service ended only that service's session, and silent sign-in brought it back while the Accounts session lasted. A sign-out on Accounts left every service signed in for up to 10 minutes.

## Decision

Where the services share a site domain (`SITE_DOMAIN`, and the preview site under it), one cookie on that domain carries the sign-in state. `SHARED_SIGN_IN_DOMAIN` names the domain for Accounts and each service; `workers.dev` hosts are separate sites, so they leave it unset and keep the old behaviour.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Accounts
  participant S as Service
  B->>A: sign in
  A-->>B: shared cookie = fingerprint
  B->>S: open a page
  S-->>B: silent sign-in (prompt=none)
  Note over S: session remembers the fingerprint
  B->>S: sign out
  S-->>B: shared cookie = signed-out
  B->>A: next request
  A-->>B: end the Accounts session
```

- **The value**: `s.` and the first 128 bits of the SHA-256 of the Accounts session cookie, written by Accounts after any request that leaves it with a session; or `signed-out`, written by any host that signs out and by Accounts when it has no session but the cookie still names one.
- **Services**: a session records the fingerprint the cookie held when it was made. It stops counting when the cookie says `signed-out` or names another fingerprint; a session without a fingerprint stops counting once the cookie names one. A fingerprint ends the pause after an explicit sign-out or a failed silent sign-in made under another fingerprint, so a sign-in on another host is picked up on the next page. `signed-out` stops silent sign-ins.
- **Accounts**: a request that carries an Accounts session and `signed-out` ends that session through Better Auth before anything else runs, so neither a page nor a silent sign-in sees it again.
- **Keeping a guest account**: a passkey, Google or Discord turns a guest into a kept account without a new sign-in, so Accounts replaces the session itself. The fingerprint changes with it, and the services drop the sessions that still say guest.
- **The cookie**: `__Secure-be-music.signed-in.<domain>`, `Domain=<domain>`, `Secure`, `HttpOnly`, `SameSite=Lax`, 400 days. The name carries the domain because the production site's cookie also reaches the preview hosts under it.

A page that skipped the Worker, from a service worker's cache or the back-forward cache, missed the silent sign-in a navigation starts; `GET /api/auth/get-session` then answers with `be-music-sign-in: available` when one would pick up the sign-in, and the player starts it. A speculative load (`Sec-Purpose`, such as the address bar's prerender) never starts a silent sign-in; when one would start, the host answers `503` so the browser discards the speculation and navigates for real. A host learns of a change on its next request: an open page shows its old state until it reloads or calls its API, which then answers as signed out.

## Trade-offs

- **The cookie is not `__Host-`**: any host under the domain can write it, the user content host included. It holds no credential and grants nothing; a forged value can only sign someone out or make a service try a silent sign-in, which still needs the Accounts session. The user content host sets no cookies and runs no script ([ADR 0048](./0048-user-content-subdomain.md)).
- **No server-side revocation**: sessions stop counting because the browser carries the new state, not because a list on a server says so. A session cookie copied off the browser stays valid for up to 10 minutes, as before.
- **Considered**: OIDC RP-Initiated Logout ends the Accounts session but leaves the other services signed in; back-channel or front-channel logout reaches every service but needs a revocation store or a frame per service. Shortening service sessions narrows the gap but does not close it and costs a silent sign-in each time.
