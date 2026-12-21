import type { Hono } from 'hono';
import {
  packageCreateSchema,
  packageDraftPatchSchema,
  createPackage,
  loadPackage,
  loadPackageDraft,
  loadEdition,
  publishPackage,
  searchPackages,
  updatePackageDraft,
  yankPackage,
  changePackageVisibility,
} from '../packages/packages.ts';
import { grantPackage, listPackageGrants, revokePackageGrant } from '../packages/grants.ts';
import { parseGrantTarget } from '../packages/rules.ts';
import { currentActor, requireAccount, type AppContext, type AppEnv } from '../context.ts';
import { draftETag, requireIfMatch } from '../drafts/drafts.ts';
import { readJSONBody } from '../http/body.ts';
import { visibilitySchema } from '../http/visibility.ts';
import { PACKAGE_VISIBILITIES } from '../db/schema.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem } from '../http/problem.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import { etagMatches } from '../releases/delivery.ts';
import { libraryReasons } from '../library/contains.ts';
import {
  subscriptionRevision,
  listSubscriptions,
  parseSubscriptionTarget,
  subscribe,
  unsubscribe,
} from '../library/subscriptions.ts';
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
 * Packages, the permissions Releases give them, and an Account's subscriptions (docs/registry-spec.md sections
 * 3.4, 3.5 and 7).
 */
export function mountPackageRoutes(v0: Hono<AppEnv>): void {
  v0.get('/packages', async (c) => {
    c.header('cache-control', 'public, max-age=60');
    c.header('access-control-allow-origin', '*');
    return c.json(await searchPackages(c, parseSearchQuery(c.req.query())));
  });

  v0.post('/packages', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, packageCreateSchema);
    return runIdempotent(c, actor, 'package.create', input, async () => ({
      status: 201,
      body: await createPackage(c, actor, input),
    }));
  });

  v0.get('/packages/:id', async (c) => {
    // A draft is shown to its editors, so the answer depends on who asks.
    return privateJSON(c, await loadPackage(c, await currentActor(c), uuidParam(c, 'id')));
  });

  v0.get('/packages/:id/draft', async (c) => {
    const draft = await loadPackageDraft(c, await requireAccount(c), uuidParam(c, 'id'));
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.patch('/packages/:id/draft', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    const patch = await readJSONBody(c.req.raw, packageDraftPatchSchema);
    const draft = await updatePackageDraft(c, actor, uuidParam(c, 'id'), generation, patch);
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.post('/packages/:id/publish', async (c) => {
    const actor = await requireAccount(c);
    const packageId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    return runIdempotent(c, actor, 'package.publish', { packageId, generation }, async () => {
      const pkg = await publishPackage(c, actor, packageId, generation);
      deliverOutbox(c);
      return { status: 201, body: pkg };
    });
  });

  v0.put('/packages/:id/visibility', async (c) => {
    const actor = await requireAccount(c);
    const { visibility } = await readJSONBody(c.req.raw, visibilitySchema(PACKAGE_VISIBILITIES));
    const pkg = await changePackageVisibility(c, actor, uuidParam(c, 'id'), visibility);
    deliverOutbox(c);
    return privateJSON(c, pkg);
  });

  v0.post('/packages/:id/yank', async (c) => {
    const pkg = await yankPackage(c, await requireAccount(c), uuidParam(c, 'id'));
    deliverOutbox(c);
    return privateJSON(c, pkg);
  });

  v0.get('/packages/:id/editions/:revision', async (c) => {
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

  v0.get('/releases/:id/package-grants', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listPackageGrants(c, actor, uuidParam(c, 'id')) });
  });

  v0.put('/releases/:id/package-grants/:target', async (c) => {
    const actor = await requireAccount(c);
    const grant = await grantPackage(c, actor, uuidParam(c, 'id'), grantTargetParam(c));
    deliverOutbox(c);
    return privateJSON(c, grant);
  });

  v0.delete('/releases/:id/package-grants/:target', async (c) => {
    const actor = await requireAccount(c);
    await revokePackageGrant(c, actor, uuidParam(c, 'id'), grantTargetParam(c));
    deliverOutbox(c);
    return c.body(null, 204);
  });

  v0.get('/me/subscriptions', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listSubscriptions(libraryContext(c), actor.sub) });
  });

  // Why a target is in the Account's library (section 3.5): the subscriptions that bring it there, empty when none do.
  v0.get('/me/library/contains', async (c) => {
    const actor = await requireAccount(c);
    const target = parseSubscriptionTarget(c.req.query('type') ?? '', c.req.query('id') ?? '');
    if (target === undefined) throw new Problem(400, 'invalid-request', 'Name a subscription target.');
    return privateJSON(c, { reasons: await libraryReasons(libraryContext(c), actor.sub, target) });
  });

  v0.get('/me/subscriptions/:type/:id', async (c) => {
    const actor = await requireAccount(c);
    const { kind, id } = subscriptionParams(c);
    return privateJSON(c, { revision: await subscriptionRevision(libraryContext(c), actor.sub, kind, id) });
  });

  v0.put('/me/subscriptions/:type/:id', async (c) => {
    const actor = await requireAccount(c);
    const { kind, id } = subscriptionParams(c);
    const { subscription, created } = await subscribe(
      libraryContext(c),
      actor.sub,
      kind,
      id,
      c.req.header('be-music-subscription-revision'),
    );
    return privateJSON(c, subscription, created ? 201 : 200);
  });

  v0.delete('/me/subscriptions/:type/:id', async (c) => {
    const actor = await requireAccount(c);
    const { kind, id } = subscriptionParams(c);
    await unsubscribe(libraryContext(c), actor.sub, kind, id, c.req.header('be-music-subscription-revision'));
    return c.body(null, 204);
  });
}
