import { Bench } from 'tinybench';
import {
  handleAuth,
  readAccess,
  readLinkedGuests,
  readSession,
  returnPath,
  silentSignInPath,
  type OIDCEnv,
} from '../src/index.ts';
import {
  isSharedSignInDomain,
  readSharedSignIn,
  sharedSignInCookieName,
  sharedSignInFingerprint,
  sharedSignInSetCookie,
} from '../src/shared-sign-in.ts';
import { socialSignInMethod } from '../src/social-sign-in.ts';
const env: OIDCEnv = {
  AUTH_ISSUER: 'https://accounts.example/api/auth',
  PUBLIC_ORIGIN: 'https://play.example',
  OIDC_CLIENT_ID: 'play',
  API_AUDIENCE: 'https://api.example',
  SESSION_SECRET: 'benchmark-secret-with-at-least-32-characters',
};
const request = new Request(`${env.PUBLIC_ORIGIN}/api/auth/get-session`);
let _sink: unknown;
const bench = new Bench({ time: 100 });
bench.add('returnPath: valid local path', () => {
  _sink = returnPath('/scores/123?mode=lr2');
});
bench.add('returnPath: reject network-path redirect', () => {
  _sink = returnPath('//attacker.example');
});
bench.add('readSession: anonymous visitor', async () => {
  _sink = await readSession(request, env);
});
bench.add('handleAuth: session endpoint for anonymous visitor', async () => {
  _sink = await handleAuth(request, env);
});
bench.add('readAccess: missing bearer credentials', async () => {
  _sink = await readAccess(request, env);
});
const accounts: OIDCEnv = {
  ...env,
  ACCOUNTS: {
    fetch: async ({ url }) =>
      Response.json(
        url.endsWith('/userinfo')
          ? { sub: 'user', 'https://be-music.app/linked-guests': ['guest-1', 'guest-2'] }
          : {
              issuer: env.AUTH_ISSUER,
              jwks_uri: `${env.AUTH_ISSUER}/jwks`,
              userinfo_endpoint: `${env.AUTH_ISSUER}/oauth2/userinfo`,
            },
      ),
  },
};
bench.add('readLinkedGuests: two guests', async () => {
  _sink = await readLinkedGuests('token', accounts);
});
bench.add('handleAuth: browser visit suppressed after explicit sign-out', async () => {
  _sink = await handleAuth(
    new Request(env.PUBLIC_ORIGIN, {
      headers: {
        accept: 'text/html',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
        cookie: '__Host-be-music.sso-check=signed-out',
      },
    }),
    env,
  );
});
bench.add('socialSignInMethod: google', () => {
  _sink = socialSignInMethod('google');
});
bench.add('silentSignInPath', () => {
  _sink = silentSignInPath('/scores/123?mode=lr2');
});
bench.add('sharedSignInCookieName', () => {
  _sink = sharedSignInCookieName('be-music.app');
});
bench.add('isSharedSignInDomain', () => {
  _sink = isSharedSignInDomain('preview.be-music.app');
});
bench.add('readSharedSignIn: fingerprint among other cookies', () => {
  _sink = readSharedSignIn(
    'a=1; __Secure-be-music.signed-in.be-music.app=s.AAAAAAAAAAAAAAAAAAAAAA; b=2',
    'be-music.app',
  );
});
bench.add('sharedSignInSetCookie', () => {
  _sink = sharedSignInSetCookie('be-music.app', 'signed-out');
});
bench.add('sharedSignInFingerprint', async () => {
  _sink = await sharedSignInFingerprint('token.signature');
});
await bench.run();
console.table(bench.table());
