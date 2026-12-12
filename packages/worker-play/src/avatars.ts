import { PLAY_AVATAR_PATH } from '@be-music/app-play/service-origins';

interface AvatarBindings {
  AUTH_ISSUER: string;
  API_AUDIENCE: string;
  ACCOUNTS: { fetch(request: Request): Promise<Response> };
  SCOREBOARD: { fetch(request: Request): Promise<Response> };
}

// COEP credentialless strips the Access cookie from cross-origin images. The browser authenticates
// to Play, then the binding reads only the public avatar without forwarding any browser credentials.
export async function serveAvatar(request: Request, env: AvatarBindings): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  if (!PLAY_AVATAR_PATH.test(pathname)) return new Response(null, { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const accounts = pathname.startsWith('/profiles/');
  const binding = accounts ? env.ACCOUNTS : env.SCOREBOARD;
  const url = new URL(pathname + search, accounts ? env.AUTH_ISSUER : env.API_AUDIENCE);
  const response = await binding.fetch(new Request(url.href, { method: request.method, redirect: 'manual' }));
  const location = response.headers.get('location');
  // Both services redirect former handles. Scoreboard can also point to an Accounts avatar.
  if (location && URL.canParse(location, url) && (response.status === 301 || response.status === 302)) {
    const target = new URL(location, url);
    const expected = target.pathname.startsWith('/profiles/') ? env.AUTH_ISSUER : env.API_AUDIENCE;
    if (PLAY_AVATAR_PATH.test(target.pathname) && target.origin === new URL(expected).origin) {
      return new Response(null, {
        status: 302,
        headers: { location: target.pathname + target.search, 'cache-control': 'private, max-age=300' },
      });
    }
  }
  const type = response.headers.get('content-type')?.split(';')[0]?.trim();
  if (response.status !== 200 || !type || !['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp'].includes(type)) {
    return new Response(null, { status: response.status === 404 ? 404 : 502 });
  }
  return new Response(request.method === 'HEAD' ? null : response.body, {
    headers: {
      'content-type': type,
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cross-origin-resource-policy': 'same-origin',
    },
  });
}
