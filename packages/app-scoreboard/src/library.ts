import type { LibraryResult, RegistryLibraryAPI } from '@be-music/registry-schema';
import type { Context, Hono } from 'hono';
import type { AppEnv } from './app.ts';

export type { LibrarySubscription } from '@be-music/registry-schema';

/** The Registry's `RegistryLibrary` entrypoint, reached through a service binding (ADR 0055). */
export type RegistryLibraryBinding = RegistryLibraryAPI;

type LibraryContext = Context<AppEnv>;

/**
 * The signed-in, non-guest Account and the Registry binding, or the error response: subscriptions need an Account
 * (docs/registry-spec.md section 3.5), and a guest keeps playing without them.
 */
function libraryAccess(c: LibraryContext): { sub: string; registry: RegistryLibraryBinding } | Response {
  const account = c.get('account');
  if (account === undefined) return c.json({ error: 'sign-in-required' }, 401);
  if (account.anonymous) return c.json({ error: 'account-required' }, 403);
  const registry = c.env.REGISTRY;
  if (registry === undefined) return c.json({ error: 'registry-unavailable' }, 503);
  return { sub: account.sub, registry };
}

const answer = <T>(c: LibraryContext, result: LibraryResult<T>, ok: (value: T) => Response) => {
  if (result.ok) return ok(result.value);
  return c.json({ error: result.code, detail: result.detail }, result.status as 400);
};

const noStore = { 'cache-control': 'private, no-store' };

/**
 * `/api/v0/library/subscriptions` and `/api/v0/library/contains`: the player's Registry subscriptions, and why a
 * target is in its library, on its own origin (docs/registry-spec.md section 3.5). The player is signed in to this
 * Worker, so it forwards each call to the Registry with the session's Account; the Registry stores and checks the
 * subscriptions.
 */
export function mountLibraryRoutes(v0: Hono<AppEnv>): void {
  v0.get('/library/subscriptions', async (c) => {
    const access = libraryAccess(c);
    if (access instanceof Response) return access;
    return answer(c, await access.registry.subscriptions(access.sub), (items) => c.json({ items }, 200, noStore));
  });

  v0.get('/library/contains', async (c) => {
    const access = libraryAccess(c);
    if (access instanceof Response) return access;
    const registry = access.registry;
    if (registry.libraryReasons === undefined) return c.json({ error: 'registry-unavailable' }, 503);
    const result = await registry.libraryReasons(access.sub, c.req.query('type') ?? '', c.req.query('id') ?? '');
    return answer(c, result, (reasons) => c.json({ reasons }, 200, noStore));
  });

  v0.get('/library/subscriptions/:type/:id', async (c) => {
    const access = libraryAccess(c);
    if (access instanceof Response) return access;
    if (!access.registry.subscriptionRevision) return c.json({ error: 'registry-unavailable' }, 503);
    const result = await access.registry.subscriptionRevision(access.sub, c.req.param('type'), c.req.param('id'));
    return answer(c, result, (revision) => c.json({ revision }, 200, noStore));
  });

  v0.put('/library/subscriptions/:type/:id', async (c) => {
    const access = libraryAccess(c);
    if (access instanceof Response) return access;
    const result = await access.registry.subscribe(
      access.sub,
      c.req.param('type'),
      c.req.param('id'),
      c.req.header('be-music-subscription-revision'),
    );
    return answer(c, result, ({ subscription, created }) => c.json(subscription, created ? 201 : 200, noStore));
  });

  v0.delete('/library/subscriptions/:type/:id', async (c) => {
    const access = libraryAccess(c);
    if (access instanceof Response) return access;
    const result = await access.registry.unsubscribe(
      access.sub,
      c.req.param('type'),
      c.req.param('id'),
      c.req.header('be-music-subscription-revision'),
    );
    return answer(c, result, () => c.body(null, 204));
  });
}
