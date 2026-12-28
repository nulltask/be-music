import { describe, expect, test } from 'vite-plus/test';
import { oauthQueryExpired, repeatOAuthRequestPath } from './oauth-query.ts';

const QUERY =
  'client_id=play&state=s&nonce=n&sign_in_method=google&choose_account=1&exp=1000&ba_iat=400000&ba_param=exp&ba_param=state&sig=x';

describe('an app sign-in request', () => {
  test('is over shortly before Better Auth refuses it', () => {
    expect(oauthQueryExpired(QUERY, 990_000)).toBe(false);
    expect(oauthQueryExpired(QUERY, 995_000)).toBe(true);
    expect(oauthQueryExpired(QUERY, 2_000_000)).toBe(true);
  });

  test('never ends without one', () => {
    expect(oauthQueryExpired('', 2_000_000)).toBe(false);
  });

  test('is made again without the old signature', () => {
    expect(repeatOAuthRequestPath(QUERY, { signedIn: false })).toBe(
      '/api/auth/oauth2/authorize?client_id=play&state=s&nonce=n&sign_in_method=google&choose_account=1',
    );
  });

  test('does not ask for an account again once signed in', () => {
    expect(repeatOAuthRequestPath(QUERY, { signedIn: true })).toBe(
      '/api/auth/oauth2/authorize?client_id=play&state=s&nonce=n',
    );
  });
});
