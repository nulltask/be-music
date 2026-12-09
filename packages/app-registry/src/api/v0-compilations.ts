import type { Hono } from 'hono';
import {
  compilationCreateSchema,
  compilationDraftPatchSchema,
  createCompilation,
  loadCompilation,
  loadCompilationDraft,
  loadEdition,
  publishCompilation,
  searchCompilations,
  updateCompilationDraft,
  yankCompilation,
} from '../compilations/compilations.ts';
import { grantCompilation, listCompilationGrants, revokeCompilationGrant } from '../compilations/grants.ts';
import { parseGrantTarget } from '../compilations/rules.ts';
import { currentActor, requireAccount, type AppContext, type AppEnv } from '../context.ts';
import { draftETag, requireIfMatch } from '../drafts/drafts.ts';
import { readJSONBody } from '../http/body.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem } from '../http/problem.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import { etagMatches } from '../releases/delivery.ts';
import { listSubscriptions, parseSubscriptionTarget, subscribe, unsubscribe } from '../library/subscriptions.ts';
import { computeManifestDigest } from '@be-music/registry-schema';
import { privateJSON, uuidParam } from './v0.ts';
import { deliverOutbox } from './v0-releases.ts';

function grantTargetParam(c: AppContext) {
  const target = parseGrantTarget(c.req.param('target') ?? '');
  if (target === undefined) throw new Problem(404, 'not-found', 'No such permission.');
  return target;
}

const libraryContext = (c: AppContext) => ({
  env: c.env,
  now: c.get('deps').now,
  origin: c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
});

function subscriptionParams(c: AppContext) {
  const target = parseSubscriptionTarget(c.req.param('type') ?? '', c.req.param('id') ?? '');
  if (target === undefined) throw new Problem(404, 'not-found', 'No such subscription target.');
  return target;
}

/**
 * Compilations, the permissions Releases give them, and an Account's subscriptions (docs/registry-spec.md sections
 * 3.4, 3.5 and 7).
 */
export function mountCompilationRoutes(v0: Hono<AppEnv>): void {
  v0.get('/compilations', async (c) => {
    c.header('cache-control', 'public, max-age=60');
    c.header('access-control-allow-origin', '*');
    return c.json(await searchCompilations(c, parseSearchQuery(c.req.query())));
  });

  v0.post('/compilations', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, compilationCreateSchema);
    return runIdempotent(c, actor, 'compilation.create', input, async () => ({
      status: 201,
      body: await createCompilation(c, actor, input),
    }));
  });

  v0.get('/compilations/:id', async (c) => {
    // A draft is shown to its editors, so the answer depends on who asks.
    return privateJSON(c, await loadCompilation(c, await currentActor(c), uuidParam(c, 'id')));
  });

  v0.get('/compilations/:id/draft', async (c) => {
    const draft = await loadCompilationDraft(c, await requireAccount(c), uuidParam(c, 'id'));
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.patch('/compilations/:id/draft', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    const patch = await readJSONBody(c.req.raw, compilationDraftPatchSchema);
    const draft = await updateCompilationDraft(c, actor, uuidParam(c, 'id'), generation, patch);
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.post('/compilations/:id/publish', async (c) => {
    const actor = await requireAccount(c);
    const compilationId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    return runIdempotent(c, actor, 'compilation.publish', { compilationId, generation }, async () => {
      const compilation = await publishCompilation(c, actor, compilationId, generation);
      deliverOutbox(c);
      return { status: 201, body: compilation };
    });
  });

  v0.post('/compilations/:id/yank', async (c) => {
    const compilation = await yankCompilation(c, await requireAccount(c), uuidParam(c, 'id'));
    deliverOutbox(c);
    return privateJSON(c, compilation);
  });

  v0.get('/compilations/:id/editions/:revision', async (c) => {
    const revision = c.req.param('revision');
    if (!/^[1-9]\d{0,8}$/.test(revision)) throw new Problem(404, 'not-found', 'No such Edition.');
    const edition = await loadEdition(c, uuidParam(c, 'id'), Number(revision));
    // The Edition never changes, but which entries are available does: the ETag follows both.
    const etag = `"${computeManifestDigest(edition).slice(0, 32)}"`;
    const headers = {
      etag,
      'cache-control': 'public, max-age=60',
      'access-control-allow-origin': '*',
    };
    if (etagMatches(c.req.header('if-none-match'), etag)) return new Response(null, { status: 304, headers });
    return c.json(edition, 200, headers);
  });

  v0.get('/releases/:id/compilation-grants', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listCompilationGrants(c, actor, uuidParam(c, 'id')) });
  });

  v0.put('/releases/:id/compilation-grants/:target', async (c) => {
    const actor = await requireAccount(c);
    const grant = await grantCompilation(c, actor, uuidParam(c, 'id'), grantTargetParam(c));
    deliverOutbox(c);
    return privateJSON(c, grant);
  });

  v0.delete('/releases/:id/compilation-grants/:target', async (c) => {
    const actor = await requireAccount(c);
    await revokeCompilationGrant(c, actor, uuidParam(c, 'id'), grantTargetParam(c));
    deliverOutbox(c);
    return c.body(null, 204);
  });

  v0.get('/me/subscriptions', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listSubscriptions(libraryContext(c), actor.sub) });
  });

  v0.put('/me/subscriptions/:type/:id', async (c) => {
    const actor = await requireAccount(c);
    const { kind, id } = subscriptionParams(c);
    const { subscription, created } = await subscribe(libraryContext(c), actor.sub, kind, id);
    return privateJSON(c, subscription, created ? 201 : 200);
  });

  v0.delete('/me/subscriptions/:type/:id', async (c) => {
    const actor = await requireAccount(c);
    const { kind, id } = subscriptionParams(c);
    await unsubscribe(libraryContext(c), actor.sub, kind, id);
    return c.body(null, 204);
  });
}
