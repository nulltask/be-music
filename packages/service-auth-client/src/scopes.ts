/** The scope a service's API asks of an access token. */
export const API_SCOPE = 'be-music:api';

/**
 * The scopes every service asks for when it signs a user in. Accounts allows each client and each API resource exactly
 * these, so a scope added here is allowed as soon as Accounts runs with it.
 */
export const SIGN_IN_SCOPES = ['openid', 'profile', API_SCOPE] as const;
