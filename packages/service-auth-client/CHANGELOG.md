# @be-music/service-auth-client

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
