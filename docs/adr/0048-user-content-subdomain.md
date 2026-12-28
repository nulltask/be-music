[日本語版](./0048-user-content-subdomain.ja.md)

# Serve user content from a subdomain of the site

Files users upload to the Registry are untrusted, so [Services and environments](../services.md) §4 asked for a registrable domain apart from `be-music.app`: content on another site cannot reach the services' cookies or pages whatever it contains. That costs a second domain and its zone, and the only free one that stays within Cloudflare, `workers.dev`, is not fit for delivery: the Cache API does not work there, Browser Integrity Check cannot be turned off and refuses clients that send a library's default `User-Agent`, and Cloudflare does not recommend it for production.

The official deployment serves user content from `usercontent.be-music.app`, and the preview from `usercontent.preview.be-music.app`. A subdomain is the same site as the services, so it is allowed only while these hold:

- **A host that serves nothing else**: the content host answers only `/releases/…`, and the Registry's host does not serve those paths. It sets no cookies and never calls Accounts, although the Registry Worker that answers for it has that binding.
- **Execute nothing**: no HTML, SVG, XML or other format that can run script. Every response carries `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, and downloads carry `Content-Disposition: attachment`.
- **Host-only cookies**: every cookie of the services and of Accounts that holds a credential or takes part in signing in uses the `__Host-` prefix, so a subdomain cannot overwrite it. A cookie that only remembers a preference (the page language, the Scoreboard's ruleset, the publisher the Registry's author pages act as) may go without: the service takes only values it knows, and checks what the account may do on every request. The shared sign-in cookie cannot carry the prefix and grants nothing ([ADR 0050](./0050-shared-sign-in-state.md)). Better Auth has no setting for the prefix, so Accounts puts it in Better Auth's cookie prefix, turns Better Auth's own `__Secure-` prefix off, and rewrites a cookie a plugin scopes to a path to `Path=/`, which `__Host-` requires (`packages/app-dashboard/src/accounts/cookies.ts`). The rename signs every account out once.
- **Exact Origin checks**: `SameSite` does not separate the content host from the services, so state-changing requests stay protected by an exact `Origin` match ([ADR 0009](./0009-accounts-profiles.md)).
- **Protect the reputation**: a malicious upload could get all of `be-music.app` flagged. Scan original archives, watch for domain warnings, and take a reported release down at once.

`USER_CONTENT_DOMAIN` names the host. A subdomain of `SITE_DOMAIN` has its preview under the preview site (`usercontent.preview.<SITE_DOMAIN>`); `scripts/cloudflare/env.ts` refuses `SITE_DOMAIN` itself, a service's host and a host under the preview site. A domain apart from `SITE_DOMAIN` still works and has its preview on `preview.<domain>`, so a self-hosted instance may keep the stricter separation. Unset, the Registry's own host serves the files.

The preview content host falls under the Cloudflare Access application that covers `*.preview.be-music.app`, and players outside the browser cannot sign in to Access. It gets an Access application of its own with a Bypass policy ([Services and environments](../services.md) §2.1); the rest of the preview stays behind Access.

## Considered options

- **A separate registrable domain**: the strongest separation, with no conditions to keep, but a second domain to buy, renew and add to the account.
- **`workers.dev`**: free, within Cloudflare and on the Public Suffix List, so a separate site. Rejected for the reasons above; it also opens the Registry's version preview URLs unless every unknown host is refused.
- **The Registry's own host**: what an instance without `USER_CONTENT_DOMAIN` does. Uploaded files then share an origin with the author pages and their session, so only the response headers stand between a mistake in content types and the session.
- **A public R2 bucket (`r2.dev` or a custom domain)**: no Worker in front, so takedowns, holds and private or unlisted releases cannot be enforced.
