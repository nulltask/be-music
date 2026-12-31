import type { LibraryResult, RegistryLibraryAPI } from '@be-music/registry-schema';
import type { Context, Hono } from 'hono';
import { describeRoute, resolver } from 'hono-openapi';
import type { AppEnv } from './app.ts';
import {
  errorResponse,
  libraryReasonsResponse,
  librarySubscriptionResponse,
  librarySubscriptionsResponse,
  subscriptionRevisionResponse,
  type Answer,
} from './api/schemas.ts';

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

const json = (description: string, schema: Parameters<typeof resolver>[0]) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

/** The answers every library route may refuse with (`libraryAccess`). */
const refusals = {
  401: json('No session: sign in first.', errorResponse(['sign-in-required'])),
  403: json('A guest has no library on the Registry.', errorResponse(['account-required'])),
  503: json('The Registry cannot be reached.', errorResponse(['registry-unavailable'])),
};
const noTarget = json('The Registry has no such target, or not in public.', errorResponse(['not-found']));
/** A change may carry the revision it was made from, in `be-music-subscription-revision`. */
const changeRefusals = {
  400: json('Not a revision.', errorResponse(['invalid-request'])),
  404: noTarget,
  409: json('The subscription changed after that revision.', errorResponse(['conflict'])),
};

/** What the OpenAPI document says of a library route besides its refusals. */
const described = (summary: string, responses: NonNullable<Parameters<typeof describeRoute>[0]['responses']>) =>
  describeRoute({ tags: ['Library'], summary, responses: { ...responses, ...refusals } });

/**
 * `/api/v0/library/subscriptions` and `/api/v0/library/contains`: the player's Registry subscriptions, and why a
 * target is in its library, on its own origin (docs/registry-spec.md section 3.5). The player is signed in to this
 * Worker, so it forwards each call to the Registry with the session's Account; the Registry stores and checks the
 * subscriptions.
 */
export function mountLibraryRoutes(v0: Hono<AppEnv>): void {
  v0.get(
    '/library/subscriptions',
    described('My Registry subscriptions', { 200: json('Oldest first.', librarySubscriptionsResponse) }),
    async (c) => {
      const access = libraryAccess(c);
      if (access instanceof Response) return access;
      return answer(c, await access.registry.subscriptions(access.sub), (items) =>
        c.json({ items } satisfies Answer<typeof librarySubscriptionsResponse>, 200, noStore),
      );
    },
  );

  v0.get(
    '/library/contains',
    described('Why a target (`type` and `id`) is in my library', {
      200: json('The reasons.', libraryReasonsResponse),
      404: noTarget,
    }),
    async (c) => {
      const access = libraryAccess(c);
      if (access instanceof Response) return access;
      const registry = access.registry;
      if (registry.libraryReasons === undefined) return c.json({ error: 'registry-unavailable' }, 503);
      const result = await registry.libraryReasons(access.sub, c.req.query('type') ?? '', c.req.query('id') ?? '');
      return answer(c, result, (reasons) =>
        c.json({ reasons } satisfies Answer<typeof libraryReasonsResponse>, 200, noStore),
      );
    },
  );

  v0.get(
    '/library/subscriptions/:type/:id',
    described('The revision of a subscription, to send with its next change', {
      200: json('The revision; 0 for a target that was never added.', subscriptionRevisionResponse),
      404: noTarget,
    }),
    async (c) => {
      const access = libraryAccess(c);
      if (access instanceof Response) return access;
      if (!access.registry.subscriptionRevision) return c.json({ error: 'registry-unavailable' }, 503);
      const result = await access.registry.subscriptionRevision(access.sub, c.req.param('type'), c.req.param('id'));
      return answer(c, result, (revision) =>
        c.json({ revision } satisfies Answer<typeof subscriptionRevisionResponse>, 200, noStore),
      );
    },
  );

  v0.put(
    '/library/subscriptions/:type/:id',
    described('Subscribe to a target', {
      200: json('I already subscribed to it.', librarySubscriptionResponse),
      201: json('Subscribed.', librarySubscriptionResponse),
      ...changeRefusals,
    }),
    async (c) => {
      const access = libraryAccess(c);
      if (access instanceof Response) return access;
      const result = await access.registry.subscribe(
        access.sub,
        c.req.param('type'),
        c.req.param('id'),
        c.req.header('be-music-subscription-revision'),
      );
      return answer(c, result, ({ subscription, created }) =>
        c.json(subscription satisfies Answer<typeof librarySubscriptionResponse>, created ? 201 : 200, noStore),
      );
    },
  );

  v0.delete(
    '/library/subscriptions/:type/:id',
    described('Unsubscribe from a target', {
      204: { description: 'I do not subscribe to it (any more).' },
      ...changeRefusals,
    }),
    async (c) => {
      const access = libraryAccess(c);
      if (access instanceof Response) return access;
      const result = await access.registry.unsubscribe(
        access.sub,
        c.req.param('type'),
        c.req.param('id'),
        c.req.header('be-music-subscription-revision'),
      );
      return answer(c, result, () => c.body(null, 204));
    },
  );
}
