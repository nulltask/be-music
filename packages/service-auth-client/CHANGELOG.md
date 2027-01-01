# @be-music/service-auth-client

## 0.5.0

### Minor Changes

- 5680cce: New `@be-music/service-auth-client/error-log`: `loggableError` leaves the parameters of a failed query, which can be session tokens or email addresses, out of a logged error, and `errorReason` tells why an expected failure happened in one line of text.
  
  A speculative page load that would start a silent sign-in is now declined with `403` instead of `503`, so monitoring does not take it for a fault. A silent sign-in that cannot be started is logged.

## 0.4.0

### Minor Changes

- 6cb0e56: Replace `verifyAccess` with `readAccess`, which throws `IssuerUnavailableError` when the issuer's metadata or keys cannot be read. `verifyAccess` returned `null` both then and for a token that is not valid, so a service could not tell the two apart. Reading the issuer's metadata, and its keys for an access token, now gives up after `ISSUER_TIMEOUT_MS` (five seconds) instead of holding the request.
- 6049da1: An account that has taken in many guests can sign in again. The session cookie listed every merged guest and passed the 4096 bytes a browser keeps at 18 of them, which sent each page through one silent sign-in after another. The tokens and the session now hold their number alone (`Identity.linkedGuestCount`, and `user.linkedGuestCount` of `/api/auth/get-session`), and the new `readLinkedGuests` asks Accounts for their names. A session or a return address too large for its cookie no longer starts such a loop: the page is shown signed out, and silent sign-ins pause. The new `./claims` entry holds the names and types of the claims Accounts and the services share.
- 1777c55: Add `@be-music/service-auth-client/scopes`: `SIGN_IN_SCOPES`, the scopes every sign-in asks for, and `API_SCOPE`, the one an API requires. Accounts allows its clients and API resources the same list, so the two cannot drift apart.

### Patch Changes

- 80ae1f9: Update jose to 6.3.1, which isolates the inputs it passes to JWS and JWE key resolvers.
- 50c9a44: Remove the reading of the sign-in cookie that all sign-ins shared before each had its own. A sign-in started with that cookie has to be started again.

## 0.3.0

### Minor Changes

- 083a35f: Add `CHOOSE_ACCOUNT_PARAM`, which a service puts on its sign-in URL so a guest can sign in to another account, and drop `alreadyContinuing` from `socialSignInToStart`. A silent sign-in that fails for any reason now returns to the page and pauses, also after an explicit sign-out, and a sign-in may take up to an hour.
- e205fa4: Share the sign-in state with Accounts and the other services: with `SHARED_SIGN_IN_DOMAIN`, a session stops counting once someone signs out on any host or signs in again, a sign-in on another host is picked up on the next page even after this service's own sign-out, and signing out here signs every host out. The new `./shared-sign-in` subpath reads and writes the site's shared cookie.

### Patch Changes

- 1cf55b8: The path a sign-in or sign-out returns to goes to the front page when it resolves to another site's address.
- 241a65e: `socialSignInToStart` starts the requested provider on `/sign-in`, where Accounts now serves its sign-in page, instead of `/login`.
- 7f7a074: Fix pages opened from the address bar or a bookmark showing as signed out until the next page: the browser had prerendered them without the silent sign-in, and showed that copy. A speculative load that would start a silent sign-in now gets `503`, so the browser navigates for real and the sign-in runs.

## 0.2.1

### Patch Changes

- db71efe: Update jose to 6.2.19, which rejects negative clock tolerances and cache durations and reports JWKS timeouts while reading the response body.
- 45888db: Update oauth4webapi to 3.8.9, which fixes HTTP authentication challenge parsing, media type comparison and empty path segments in OIDC discovery.

## 0.2.0

### Minor Changes

- 694e532: Add a social sign-in path that puts `sign_in_method` on the Accounts authorization request when sign-in is opened with Google or Discord.

## 0.1.2

### Patch Changes

- eece269: Update jose to the latest release.

## 0.1.1

### Patch Changes

- 567d9fc: Automatically establish an app session from an existing Accounts session when a browser opens a service page. Use prompt=none with PKCE and state validation, keep public pages accessible when Accounts is signed out, and suppress automatic retries after explicit sign-out.
  
  Rename the package from `@be-music/auth-client` to `@be-music/service-auth-client` to identify its role consistently. Update imports and package filters to the new name.

## 0.1.0

### Minor Changes

- dfc7a17: Provide server-side OIDC sign-in, callback, session, account-management and sign-out handlers for services on shared or unrelated domains.
  
  - Use Authorization Code with PKCE, state and nonce checks, signed-token validation and encrypted host-only session cookies.
  - Validate resource-bound access tokens and expose issuer-scoped identities without returning tokens to browser JavaScript.
