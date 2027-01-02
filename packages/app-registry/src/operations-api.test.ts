import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { abortExpiredUploads, discardStaleStaging, STAGING_GRACE_MS } from './drafts/expiry.ts';
import { DRAFT_QUOTA, DRAFT_QUOTA_WINDOW_MS } from './drafts/quotas.ts';
import { DEFAULT_PREPARE_SLOTS } from './prepare/slots.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { IDEMPOTENCY_RESERVATION_MS, IDEMPOTENCY_TTL_MS, purgeExpiredIdempotencyKeys } from './http/idempotency.ts';
import { limitClassOf } from './http/rate-limit.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
/** How many searches the fake limiter still lets through. */
let searchesLeft = Infinity;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = {
    ...bindings.env,
    MODERATOR_SUBS: 'mod',
    SEARCH_LIMITER: {
      limit: async () => ({ success: (searchesLeft -= 1) >= 0 }),
    } as RateLimit,
  };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

let keys = 0;
const key = () => `operations-${(keys += 1)}`;
const json = async (response: Response) => (await response.json()) as Record<string, any>;

const setIntake = (body: object) => registry.request('/v0/admin/intake', { method: 'PUT', as: 'mod', json: body });

async function newDraft(as: string) {
  const publisherId = await registry.artistOf(as);
  return json(
    await registry.request('/v0/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: { publisherId, config: { rights: WEB_ONLY } },
    }),
  );
}

async function declareAndPrepare(as: string, draft: { id: string; generation: number }) {
  await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as,
    key: key(),
    json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
  });
  return registry.request(`/v0/drafts/${draft.id}/prepare`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
}

describe('limitClassOf', () => {
  test('counts uploads, publications, reports, searches, new drafts and retries', () => {
    expect(limitClassOf('POST', '/v0/drafts/x/uploads')).toBe('upload');
    expect(limitClassOf('POST', '/v0/drafts/x/upload-bundles')).toBe('upload');
    expect(limitClassOf('POST', '/v0/drafts')).toBe('draft');
    expect(limitClassOf('POST', '/drafts')).toBe('draft');
    expect(limitClassOf('POST', '/v0/registrations')).toBe('draft');
    expect(limitClassOf('POST', '/drafts/x/update')).toBe('draft');
    expect(limitClassOf('POST', '/drafts/x/settings')).toBeUndefined();
    expect(limitClassOf('POST', '/v0/jobs/x/retry')).toBe('retry');
    expect(limitClassOf('POST', '/jobs/x/retry')).toBe('retry');
    expect(limitClassOf('POST', '/v0/jobs/x/cancel')).toBeUndefined();
    expect(limitClassOf('GET', '/v0/drafts')).toBeUndefined();
    expect(limitClassOf('POST', '/v0/drafts/x/publish')).toBe('publish');
    expect(limitClassOf('POST', '/courses/x/publish')).toBe('publish');
    expect(limitClassOf('POST', '/v0/reports')).toBe('report');
    expect(limitClassOf('POST', '/report/x')).toBe('report');
    expect(limitClassOf('GET', '/report/x')).toBeUndefined();
    expect(limitClassOf('GET', '/v0/tracks')).toBe('search');
    expect(limitClassOf('GET', '/v0/charts/resolve')).toBe('search');
    expect(limitClassOf('GET', '/v0/tracks/x')).toBeUndefined();
    // The public lists of the pages search too; a page of one subject does not.
    for (const path of ['/artists', '/tracks', '/packages', '/courses', '/difficulty-tables']) {
      expect(limitClassOf('GET', path)).toBe('search');
    }
    expect(limitClassOf('GET', '/artists/ann')).toBeUndefined();
    expect(limitClassOf('GET', '/')).toBeUndefined();
    expect(limitClassOf('GET', '/v0/drafts/x/uploads')).toBeUndefined();
    expect(limitClassOf('PUT', '/v0/uploads/x/parts/1')).toBeUndefined();
  });

  test('answers 429 once the limiter refuses', async () => {
    searchesLeft = 1;
    expect((await registry.request('/v0/tracks')).status).toBe(200);
    const refused = await registry.request('/v0/tracks');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('60');
    expect(await json(refused)).toMatchObject({ code: 'rate-limited' });
    searchesLeft = Infinity;
  });
});

test('the admin routes answer anyone but a moderator as a route that does not exist', async () => {
  const form = new URLSearchParams({ paused: 'true' });
  const guest = { 'x-test-guest': '1' };
  const readers = [{}, { as: 'ann' }, { as: 'guest', headers: guest }, { as: 'mod', headers: guest }];
  for (const reader of readers) {
    const answer = async (path: string, init: object = {}) => {
      const response = await registry.request(path, { ...reader, ...init });
      const { requestId: _, ...problem } = await json(response);
      return { status: response.status, problem };
    };
    const missing = await answer('/v0/admin/nope');
    expect(missing.status).toBe(404);
    expect(await answer('/v0/admin/reports')).toEqual(missing);
    expect(await answer('/v0/admin/intake', { method: 'PUT', json: { paused: true } })).toEqual(missing);
    expect((await registry.request('/admin/intake', { ...reader, method: 'POST', body: form })).status).toBe(404);
  }
  expect(await json(await registry.request('/v0/admin/intake', { as: 'mod' }))).toEqual({ paused: false });
});

describe('intake', () => {
  test('only moderators read or change it', async () => {
    expect((await registry.request('/v0/admin/intake', { as: 'ann' })).status).toBe(404);
    expect(
      (await registry.request('/v0/admin/intake', { method: 'PUT', as: 'ann', json: { paused: true } })).status,
    ).toBe(404);
    expect(await json(await registry.request('/v0/admin/intake', { as: 'mod' }))).toEqual({ paused: false });
  });

  test('paused, refuses new uploads and preparations until resumed, and is audited', async () => {
    const scanned = await steps.scannedDraft('pat');
    const draft = await newDraft('pat');
    const paused = await setIntake({ paused: true, reason: 'cost alert' });
    expect(await json(paused)).toMatchObject({ paused: true, reason: 'cost alert', updatedBySub: 'mod' });

    const upload = await registry.request(`/v0/drafts/${draft.id}/uploads`, {
      method: 'POST',
      as: 'pat',
      key: key(),
      json: { path: 'song/a.bms', size: 10 },
    });
    expect(upload.status).toBe(503);
    expect(await json(upload)).toMatchObject({ code: 'intake-paused', detail: expect.stringContaining('cost alert') });
    expect((await declareAndPrepare('pat', scanned)).status).toBe(503);

    expect((await setIntake({ paused: false })).status).toBe(200);
    const resumed = await registry.request(`/v0/drafts/${draft.id}/uploads`, {
      method: 'POST',
      as: 'pat',
      key: key(),
      json: { path: 'song/a.bms', size: 10 },
    });
    expect(resumed.status).toBe(201);
    const audit = await env.DB.prepare(
      `select action from audit_events where target_id = 'intake' order by created_at`,
    ).all<{ action: string }>();
    expect(audit.results.map((row) => row.action)).toEqual(['intake.pause', 'intake.resume']);
  });

  test('paused, refuses a job retry from the API and from the page', async () => {
    const draft = await steps.scannedDraft('pru');
    const job = await json(await declareAndPrepare('pru', draft));
    await registry.request(`/v0/jobs/${job.id}/cancel`, { method: 'POST', as: 'pru' });
    registry.state.background.splice(0);
    await setIntake({ paused: true, reason: 'cost alert' });
    const refused = await registry.request(`/v0/jobs/${job.id}/retry`, { method: 'POST', as: 'pru' });
    expect(refused.status).toBe(503);
    expect(await json(refused)).toMatchObject({ code: 'intake-paused' });
    const page = await registry.request(`/jobs/${job.id}/retry`, { method: 'POST', as: 'pru' });
    expect(page.status).toBe(503);
    // The reason stands with the explanation, above the folded technical details.
    expect((await page.text()).split('<details')[0]).toContain('Reason: cost alert');
    expect(registry.state.background).toHaveLength(0);
    await setIntake({ paused: false });
    expect((await registry.request(`/v0/jobs/${job.id}/retry`, { method: 'POST', as: 'pru' })).status).toBe(200);
    await registry.runBackground();
  });

  test('the admin page shows it and pauses it from a form', async () => {
    const page = await (await registry.request('/admin', { as: 'mod' })).text();
    expect(page).toContain('action="/admin/intake"');
    const form = new FormData();
    form.set('paused', 'true');
    form.set('reason', 'maintenance');
    const posted = await registry.request('/admin/intake', { method: 'POST', as: 'mod', body: form });
    expect(posted.status).toBe(303);
    expect(await json(await registry.request('/v0/admin/intake', { as: 'mod' }))).toMatchObject({
      paused: true,
      reason: 'maintenance',
    });
    expect(posted.headers.get('location')).toBe('/admin?notice=paused');
    const paused = await (await registry.request('/admin?notice=paused', { as: 'mod' })).text();
    expect(paused).toContain('data-admin-notice="paused"');
    expect(paused).toContain('Reason: maintenance');
    await setIntake({ paused: false });
  });
});

describe('preparations', () => {
  test('at most PREPARES_PER_PUBLISHER at a time per publisher', async () => {
    const drafts = [];
    for (let n = 0; n <= DEFAULT_PREPARE_SLOTS.perPublisher; n += 1) drafts.push(await steps.scannedDraft('quinn'));
    const last = drafts.pop()!;
    for (const draft of drafts) expect((await declareAndPrepare('quinn', draft)).status).toBe(202);
    const busy = await declareAndPrepare('quinn', last);
    expect(busy.status).toBe(429);
    expect(await json(busy)).toMatchObject({ code: 'too-many-jobs' });
    await registry.runBackground();
    expect((await declareAndPrepare('quinn', last)).status).toBe(202);
    await registry.runBackground();
  });

  test('a retried preparation waits for a slot too', async () => {
    const first = await steps.scannedDraft('sage');
    const others = [];
    for (let n = 0; n < DEFAULT_PREPARE_SLOTS.perPublisher; n += 1) others.push(await steps.scannedDraft('sage'));
    const job = await json(await declareAndPrepare('sage', first));
    const cancelled = await registry.request(`/v0/jobs/${job.id}/cancel`, { method: 'POST', as: 'sage', key: key() });
    expect(cancelled.status).toBe(200);
    for (const draft of others) expect((await declareAndPrepare('sage', draft)).status).toBe(202);
    const retry = () => registry.request(`/v0/jobs/${job.id}/retry`, { method: 'POST', as: 'sage', key: key() });
    const busy = await retry();
    expect(busy.status).toBe(429);
    expect(await json(busy)).toMatchObject({ code: 'too-many-jobs' });
    await registry.runBackground();
    expect((await retry()).status).toBe(200);
    await registry.runBackground();
  });
});

describe('draft quota', () => {
  test('an Account starts at most DRAFT_QUOTA drafts a day', async () => {
    const draft = await newDraft('tess');
    // A deleted draft still counts as started.
    const deleted = await registry.request(`/v0/drafts/${draft.id}`, { method: 'DELETE', as: 'tess', key: key() });
    expect(deleted.status).toBe(204);
    const row = await env.DB.prepare(
      `select actor_sub, created_at from audit_events where target_id = ? and action = 'draft.create'`,
    )
      .bind(draft.id)
      .first<{ actor_sub: string; created_at: number }>();
    const insert = env.DB.prepare(
      `insert into audit_events (id, actor_sub, action, target_id, request_id, created_at)
       values (?1, ?2, 'draft.create', ?1, 'test', ?3)`,
    );
    await env.DB.batch(
      Array.from({ length: DRAFT_QUOTA - 1 }, () => insert.bind(crypto.randomUUID(), row!.actor_sub, row!.created_at)),
    );
    const publisherId = await registry.artistOf('tess');
    for (const path of ['/v0/drafts', '/v0/registrations']) {
      const refused = await registry.request(path, {
        method: 'POST',
        as: 'tess',
        key: key(),
        json:
          path === '/v0/drafts'
            ? { publisherId, config: { rights: WEB_ONLY } }
            : { publisherId, declareAfterUpload: true, termsVersion: DEFAULT_TERMS_VERSION },
      });
      expect(await json(refused)).toMatchObject({ code: 'draft-quota' });
      expect(refused.status).toBe(429);
    }
    // A day later the drafts no longer count.
    await env.DB.prepare('update audit_events set created_at = created_at - ?2 where actor_sub = ?1')
      .bind(row!.actor_sub, DRAFT_QUOTA_WINDOW_MS)
      .run();
    expect((await newDraft('tess')).id).toBeTypeOf('string');
  });
});

describe("an Account's own draft quota", () => {
  const path = (sub: string) => `/v0/admin/draft-quotas/${sub}`;
  const put = (sub: string, limit: unknown, as = 'mod') =>
    registry.request(path(sub), { method: 'PUT', as, json: { limit } });
  const start = async (as: string) => {
    const publisherId = await registry.artistOf(as);
    const response = await registry.request('/v0/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: { publisherId, config: { rights: WEB_ONLY } },
    });
    return response.status;
  };
  const post = (fields: Record<string, string>, as = 'mod') => {
    const body = new FormData();
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    return registry.request('/admin/draft-quotas', { method: 'POST', as, body });
  };
  const quotaOf = async (sub: string) =>
    (await json(await registry.request('/v0/admin/draft-quotas', { as: 'mod' }))).items.find(
      (item: { accountSub: string }) => item.accountSub === sub,
    );

  test('only moderators read or change it', async () => {
    await registry.artistOf('uma');
    for (const refused of [
      await registry.request('/v0/admin/draft-quotas', { as: 'uma' }),
      await registry.request('/admin/artist-suggestions?q=uma', { as: 'uma' }),
      await put('uma', null, 'uma'),
      await registry.request(path('uma'), { method: 'DELETE', as: 'uma' }),
      await post({ artist: 'uma', mode: 'unlimited' }, 'uma'),
    ]) {
      expect(refused.status).toBe(404);
    }
    expect(await quotaOf('uma')).toBeUndefined();
  });

  test('limits, lifts and restores what the Account may start, audited', async () => {
    expect(await start('vic')).toBe(201);
    expect((await put('vic', 1)).status).toBe(200);
    expect(await quotaOf('vic')).toMatchObject({
      limit: 1,
      started: 1,
      artist: { slug: 'vic', displayName: 'VIC' },
      updatedBySub: 'mod',
    });
    expect(await start('vic')).toBe(429);
    // Another Account keeps the default.
    expect(await start('wes')).toBe(201);
    // No limit, past the default too.
    await env.DB.batch(
      Array.from({ length: DRAFT_QUOTA }, () =>
        env.DB.prepare(
          `insert into audit_events (id, actor_sub, action, target_id, request_id, created_at)
           values (?1, 'vic', 'draft.create', ?1, 'test', ?2)`,
        ).bind(crypto.randomUUID(), registry.state.clock),
      ),
    );
    expect((await put('vic', null)).status).toBe(200);
    expect(await start('vic')).toBe(201);
    // Back to the default, which those drafts pass. Doing it again changes and records nothing.
    for (let times = 0; times < 2; times += 1) {
      expect((await registry.request(path('vic'), { method: 'DELETE', as: 'mod' })).status).toBe(200);
    }
    expect(await quotaOf('vic')).toBeUndefined();
    expect(await start('vic')).toBe(429);
    const audit = await env.DB.prepare(
      `select action, detail_json from audit_events where target_id = 'vic' order by created_at`,
    ).all<{ action: string; detail_json: string }>();
    expect(audit.results.map((row) => [row.action, JSON.parse(row.detail_json)])).toEqual([
      ['draft-quota.set', { limit: 1 }],
      ['draft-quota.set', { limit: null }],
      ['draft-quota.reset', {}],
    ]);
  });

  test('refuses an unknown Account and a limit that is not a whole number in range', async () => {
    expect((await put('nobody', 5)).status).toBe(404);
    await registry.artistOf('xia');
    for (const limit of [0, -1, 1.5, 100_001, '5', undefined]) expect((await put('xia', limit)).status).toBe(422);
  });

  test('the admin page sets it from a form', async () => {
    await registry.artistOf('yui');
    const suggested = await json(await registry.request('/admin/artist-suggestions?q=@yui', { as: 'mod' }));
    expect(suggested.items).toMatchObject([{ id: 'yui', label: 'YUI · @yui' }]);

    const saved = await post({ artist: '@Yui', mode: 'limit', limit: '２５０' });
    expect(saved.headers.get('location')).toBe('/admin?notice=quota-saved');
    expect(await quotaOf('yui')).toMatchObject({ limit: 250 });
    await post({ account: 'yui', mode: 'unlimited', limit: '250' });
    expect(await quotaOf('yui')).toMatchObject({ limit: null });

    const wrong = await post({ account: 'yui', mode: 'limit', limit: 'many' });
    expect(wrong.status).toBe(422);
    expect(await wrong.text()).toContain('value="many"');
    const unknown = await post({ artist: 'nobody', mode: 'unlimited' });
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain('value="nobody"');

    const reset = await post({ account: 'yui', mode: 'default' });
    expect(reset.headers.get('location')).toBe('/admin?notice=quota-reset');
    expect(await quotaOf('yui')).toBeUndefined();
  });
});

describe('abortExpiredUploads', () => {
  test('aborts uploads left open past their expiry and returns an empty draft to DRAFT', async () => {
    const draft = await newDraft('rae');
    const session = await json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as: 'rae',
        key: key(),
        json: { path: 'song/a.bms', size: 10 },
      }),
    );
    const state = async () =>
      (
        await env.DB.prepare('select state from upload_sessions where id = ?')
          .bind(session.id)
          .first<{ state: string }>()
      )?.state;
    // Uploads other tests left open expire earlier; this one waits for its own expiry.
    await abortExpiredUploads(env, Date.parse(session.expiresAt) - 1);
    expect(await state()).toBe('open');
    expect(await abortExpiredUploads(env, Date.parse(session.expiresAt))).toBeGreaterThanOrEqual(1);
    expect(await state()).toBe('aborted');
    expect(await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'rae' }))).toMatchObject({
      state: 'DRAFT',
    });
    expect(await abortExpiredUploads(env, Date.parse(session.expiresAt))).toBe(0);
  });
});

describe('discardStaleStaging', () => {
  const sessionsOf = async (draftId: string) =>
    (
      await env.DB.prepare('select state, r2_key from upload_sessions where draft_id = ?')
        .bind(draftId)
        .all<{ state: string; r2_key: string }>()
    ).results;

  test('deletes the staged files of a draft left untouched for the grace, and returns it to DRAFT', async () => {
    const draft = await steps.scannedDraft('una');
    const [session] = await sessionsOf(draft.id);
    const updated = await env.DB.prepare('select updated_at from drafts where id = ?')
      .bind(draft.id)
      .first<{ updated_at: number }>();
    const due = updated!.updated_at + STAGING_GRACE_MS;
    await discardStaleStaging(env, due - 1);
    expect(await env.STAGING!.head(session!.r2_key)).not.toBeNull();
    expect(await discardStaleStaging(env, due)).toBeGreaterThanOrEqual(2);
    expect(await env.STAGING!.head(session!.r2_key)).toBeNull();
    expect((await sessionsOf(draft.id)).every((row) => row.state === 'aborted')).toBe(true);
    expect(await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'una' }))).toMatchObject({
      state: 'DRAFT',
      generation: draft.generation + 1,
    });
    expect((await registry.request(`/v0/drafts/${draft.id}/scan-report`, { as: 'una' })).status).toBe(404);
  });

  test('skips a draft a job holds, and clears a published one at once', async () => {
    const held = await steps.scannedDraft('val');
    await env.DB.prepare(`update drafts set state = 'PREPARING', updated_at = 0 where id = ?`).bind(held.id).run();
    const ready = await steps.readyDraft('val');
    const publish = await registry.request(`/v0/drafts/${ready.id}/publish`, {
      method: 'POST',
      as: 'val',
      key: key(),
      headers: { 'if-match': `"${ready.generation}"` },
      json: { visibility: 'unlisted' },
    });
    expect(publish.status).toBe(201);
    await discardStaleStaging(env, registry.state.clock);
    expect((await sessionsOf(held.id)).every((row) => row.state === 'completed')).toBe(true);
    const published = await sessionsOf(ready.id);
    expect(published.every((row) => row.state === 'aborted')).toBe(true);
    expect(await env.STAGING!.head(published[0]!.r2_key)).toBeNull();
    expect(await json(await registry.request(`/v0/drafts/${ready.id}`, { as: 'val' }))).toMatchObject({
      state: 'PUBLISHED',
      generation: ready.generation,
    });
    await env.DB.prepare(`update drafts set state = 'SCANNED' where id = ?`).bind(held.id).run();
  });
});

describe('idempotency keys', () => {
  const post = (as: string, idempotencyKey: string, publisherId: string) =>
    registry.request('/v0/drafts', { method: 'POST', as, key: idempotencyKey, json: { publisherId } });

  test('are purged once they expire', async () => {
    const publisherId = await registry.artistOf('wes');
    expect((await post('wes', 'purge-me', publisherId)).status).toBe(201);
    const stored = () =>
      env.DB.prepare(`select expires_at from idempotency_keys where actor_sub = 'wes' and key = 'purge-me'`).first<{
        expires_at: number;
      }>();
    const { expires_at: expiresAt } = (await stored())!;
    await purgeExpiredIdempotencyKeys(env.DB, expiresAt - 1);
    expect(await stored()).not.toBeNull();
    expect(await purgeExpiredIdempotencyKeys(env.DB, expiresAt)).toBeGreaterThanOrEqual(1);
    expect(await stored()).toBeNull();
  });

  test('a reservation left unanswered lapses, so a retry is not refused for a day', async () => {
    const publisherId = await registry.artistOf('xan');
    const first = await json(await post('xan', 'abandoned', publisherId));
    // The first invocation ended between reserving the key and storing its answer.
    await env.DB.prepare(
      `update idempotency_keys set status = 0, result_json = '' where actor_sub = 'xan' and key = 'abandoned'`,
    ).run();
    expect((await post('xan', 'abandoned', publisherId)).status).toBe(409);
    await env.DB.prepare(`update idempotency_keys set expires_at = ?1 where actor_sub = 'xan' and key = 'abandoned'`)
      .bind(registry.state.clock + IDEMPOTENCY_TTL_MS - IDEMPOTENCY_RESERVATION_MS)
      .run();
    const retried = await post('xan', 'abandoned', publisherId);
    expect(retried.status).toBe(201);
    expect((await json(retried)).id).not.toBe(first.id);
  });
});
