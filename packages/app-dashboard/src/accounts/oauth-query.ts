import { CHOOSE_ACCOUNT_PARAM, SOCIAL_SIGN_IN_PARAM } from '@be-music/service-auth-client/social-sign-in';

/** A request this close to its end counts as over: the answer to it still has to arrive in time. */
const MARGIN_MS = 5000;

/**
 * Whether an app's sign-in request, as Better Auth signs it into the sign-in page's address (`oauth_query`), is over.
 * It lasts ten minutes, and Better Auth then refuses every sign-in that carries it.
 */
export function oauthQueryExpired(oauthQuery: string, now: number): boolean {
  const expires = new URLSearchParams(oauthQuery).get('exp');
  return expires !== null && Number(expires) * 1000 - MARGIN_MS <= now;
}

/**
 * The address that makes the same sign-in request again: the app's own parameters without Better Auth's signature. The
 * app still holds the state of the request, so it finishes as the first one would have. With `signedIn` the user is
 * done choosing an account, so the request no longer asks for one.
 */
export function repeatOAuthRequestPath(oauthQuery: string, { signedIn }: { signedIn: boolean }): string {
  const params = new URLSearchParams(oauthQuery);
  for (const name of new Set(params.keys()))
    if (name === 'sig' || name === 'exp' || name.startsWith('ba_')) params.delete(name);
  if (signedIn) {
    params.delete(CHOOSE_ACCOUNT_PARAM);
    params.delete(SOCIAL_SIGN_IN_PARAM);
  }
  return `/api/auth/oauth2/authorize?${params}`;
}
