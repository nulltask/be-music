# @be-music/service-auth-client

## 0.3.0

### Minor Changes

- 4e8571a: Add `CHOOSE_ACCOUNT_PARAM`, which a service puts on its sign-in URL so a guest can sign in to another account, and drop `alreadyContinuing` from `socialSignInToStart`. A silent sign-in that fails for any reason now returns to the page and pauses, also after an explicit sign-out, and a sign-in may take up to an hour.
- f8676ca: Share the sign-in state with Accounts and the other services: with `SHARED_SIGN_IN_DOMAIN`, a session stops counting once someone signs out on any host or signs in again, a sign-in on another host is picked up on the next page even after this service's own sign-out, and signing out here signs every host out. The new `./shared-sign-in` subpath reads and writes the site's shared cookie.

### Patch Changes

- 087d4e1: The path a sign-in or sign-out returns to goes to the front page when it resolves to another site's address.
- 05c2ef2: `socialSignInToStart` starts the requested provider on `/sign-in`, where Accounts now serves its sign-in page, instead of `/login`.
- 6df9cb8: Fix pages opened from the address bar or a bookmark showing as signed out until the next page: the browser had prerendered them without the silent sign-in, and showed that copy. A speculative load that would start a silent sign-in now gets `503`, so the browser navigates for real and the sign-in runs.

## 0.2.1

### Patch Changes

- 76ef702: Update jose to 6.2.19, which rejects negative clock tolerances and cache durations and reports JWKS timeouts while reading the response body.
- b8276c7: Update oauth4webapi to 3.8.9, which fixes HTTP authentication challenge parsing, media type comparison and empty path segments in OIDC discovery.

## 0.2.0

### Minor Changes

- e9c7f10: Add a social sign-in path that puts `sign_in_method` on the Accounts authorization request when sign-in is opened with Google or Discord.

## 0.1.2

### Patch Changes

- d6ea2e8: Update jose to the latest release.

## 0.1.1

### Patch Changes

- a4d296e: Automatically establish an app session from an existing Accounts session when a browser opens a service page. Use prompt=none with PKCE and state validation, keep public pages accessible when Accounts is signed out, and suppress automatic retries after explicit sign-out.
  
  Rename the package from `@be-music/auth-client` to `@be-music/service-auth-client` to identify its role consistently. Update imports and package filters to the new name.

## 0.1.0

### Minor Changes

- 8a051a5: Provide server-side OIDC sign-in, callback, session, account-management and sign-out handlers for services on shared or unrelated domains.
  
  - Use Authorization Code with PKCE, state and nonce checks, signed-token validation and encrypted host-only session cookies.
  - Validate resource-bound access tokens and expose issuer-scoped identities without returning tokens to browser JavaScript.
