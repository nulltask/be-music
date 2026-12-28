import { expect, test, vi } from 'vite-plus/test';
import { serveAvatar } from './avatars.ts';

const play = 'https://play.preview.be-music.app';
const accounts = 'https://preview.be-music.app';
const profile = '/profiles/nulltask/avatar?v=g';

function bindings() {
  const fetch = vi.fn(
    async (_request: Request) =>
      new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml', 'set-cookie': 'unwanted=1' } }),
  );
  return {
    AUTH_ISSUER: accounts + '/api/auth',
    API_AUDIENCE: 'https://scoreboard.preview.be-music.app',
    ACCOUNTS: { fetch },
    SCOREBOARD: { fetch: vi.fn(async (_request: Request) => Response.redirect(accounts + profile, 302)) },
  };
}

test('reads the versioned Accounts image without forwarding browser or response credentials', async () => {
  const env = bindings();
  const response = await serveAvatar(
    new Request(play + profile, {
      headers: { cookie: 'session=value', authorization: 'Bearer secret', 'cf-access-jwt-assertion': 'private' },
    }),
    env,
  );
  const [request] = env.ACCOUNTS.fetch.mock.calls[0]!;
  expect(request.url).toBe(accounts + profile);
  expect(request.redirect).toBe('manual');
  for (const name of ['cookie', 'authorization', 'cf-access-jwt-assertion'])
    expect(request.headers.has(name)).toBe(false);
  expect(response.headers.has('set-cookie')).toBe(false);
  expect(response.headers.get('content-security-policy')).toContain('sandbox');
  expect(response.headers.get('content-type')).toBe('image/svg+xml');
  expect(await response.text()).toBe('<svg/>');
});

test('keeps Scoreboard and former handle redirects on Play', async () => {
  const env = bindings();
  const response = await serveAvatar(new Request(play + '/players/test/avatar'), env);
  expect(env.SCOREBOARD.fetch.mock.calls[0]![0].url).toBe(env.API_AUDIENCE + '/players/test/avatar');
  expect(response.headers.get('location')).toBe(profile);
  env.ACCOUNTS.fetch.mockResolvedValueOnce(
    new Response(null, { status: 301, headers: { location: '/profiles/new_name/avatar?v=g' } }),
  );
  expect((await serveAvatar(new Request(play + profile), env)).headers.get('location')).toBe(
    '/profiles/new_name/avatar?v=g',
  );
  env.ACCOUNTS.fetch.mockResolvedValueOnce(new Response(null, { headers: { 'content-type': 'image/webp' } }));
  const head = await serveAvatar(new Request(play + profile, { method: 'HEAD' }), env);
  expect(head.status).toBe(200);
  expect(head.body).toBeNull();
  expect(env.ACCOUNTS.fetch.mock.calls[1]![0].method).toBe('HEAD');
});

test('rejects non-avatar routes, writes, arbitrary redirects and HTML', async () => {
  const env = bindings();
  expect((await serveAvatar(new Request(play + '/api/auth'), env)).status).toBe(404);
  expect((await serveAvatar(new Request(play + profile, { method: 'POST' }), env)).status).toBe(405);
  expect(env.ACCOUNTS.fetch).not.toHaveBeenCalled();
  for (const reply of [
    Response.redirect('https://other.example' + profile),
    Response.redirect(accounts + '/login'),
    new Response('login', { headers: { 'content-type': 'text/html' } }),
  ]) {
    env.ACCOUNTS.fetch.mockResolvedValueOnce(reply);
    expect((await serveAvatar(new Request(play + profile), env)).status).toBe(502);
  }
  env.ACCOUNTS.fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect((await serveAvatar(new Request(play + profile), env)).status).toBe(404);
});
