import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { abortExpiredUploads } from './drafts/expiry.ts';
import { DRAFT_QUOTA, DRAFT_QUOTA_WINDOW_MS } from './drafts/drafts.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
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

const setIntake = (body: object) => registry.request('/v1/admin/intake', { method: 'PUT', as: 'mod', json: body });

async function newDraft(as: string) {
  const publisherId = await registry.artistOf(as);
  return json(
    await registry.request('/v1/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: { publisherId, config: { rights: WEB_ONLY } },
    }),
  );
}

async function declareAndPrepare(as: string, draft: { id: string; generation: number }) {
  await registry.request(`/v1/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as,
    key: key(),
    json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
  });
  return registry.request(`/v1/drafts/${draft.id}/prepare`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
}

describe('limitClassOf', () => {
  test('counts uploads, publications, reports, searches, new drafts and retries', () => {
    expect(limitClassOf('POST', '/v1/drafts/x/uploads')).toBe('upload');
    expect(limitClassOf('POST', '/v1/drafts')).toBe('draft');
    expect(limitClassOf('POST', '/drafts')).toBe('draft');
    expect(limitClassOf('POST', '/v1/jobs/x/retry')).toBe('retry');
    expect(limitClassOf('POST', '/jobs/x/retry')).toBe('retry');
    expect(limitClassOf('POST', '/v1/jobs/x/cancel')).toBeUndefined();
    expect(limitClassOf('GET', '/v1/drafts')).toBeUndefined();
    expect(limitClassOf('POST', '/v1/drafts/x/publish')).toBe('publish');
    expect(limitClassOf('POST', '/courses/x/publish')).toBe('publish');
    expect(limitClassOf('POST', '/v1/reports')).toBe('report');
    expect(limitClassOf('GET', '/v1/tracks')).toBe('search');
    expect(limitClassOf('GET', '/v1/charts/resolve')).toBe('search');
    expect(limitClassOf('GET', '/v1/tracks/x')).toBeUndefined();
    expect(limitClassOf('GET', '/v1/drafts/x/uploads')).toBeUndefined();
    expect(limitClassOf('PUT', '/v1/uploads/x/parts/1')).toBeUndefined();
  });

  test('answers 429 once the limiter refuses', async () => {
    searchesLeft = 1;
    expect((await registry.request('/v1/tracks')).status).toBe(200);
    const refused = await registry.request('/v1/tracks');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('60');
    expect(await json(refused)).toMatchObject({ code: 'rate-limited' });
    searchesLeft = Infinity;
  });
});

describe('intake', () => {
  test('only moderators read or change it', async () => {
    expect((await registry.request('/v1/admin/intake', { as: 'ann' })).status).toBe(404);
    expect(
      (await registry.request('/v1/admin/intake', { method: 'PUT', as: 'ann', json: { paused: true } })).status,
    ).toBe(404);
    expect(await json(await registry.request('/v1/admin/intake', { as: 'mod' }))).toEqual({ paused: false });
  });

  test('paused, refuses new uploads and preparations until resumed, and is audited', async () => {
    const scanned = await steps.scannedDraft('pat');
    const draft = await newDraft('pat');
    const paused = await setIntake({ paused: true, reason: 'cost alert' });
    expect(await json(paused)).toMatchObject({ paused: true, reason: 'cost alert', updatedBySub: 'mod' });

    const upload = await registry.request(`/v1/drafts/${draft.id}/uploads`, {
      method: 'POST',
      as: 'pat',
      key: key(),
      json: { path: 'song/a.bms', size: 10 },
    });
    expect(upload.status).toBe(503);
    expect(await json(upload)).toMatchObject({ code: 'intake-paused', detail: expect.stringContaining('cost alert') });
    expect((await declareAndPrepare('pat', scanned)).status).toBe(503);

    expect((await setIntake({ paused: false })).status).toBe(200);
    const resumed = await registry.request(`/v1/drafts/${draft.id}/uploads`, {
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

  test('the admin page shows it and pauses it from a form', async () => {
    const page = await (await registry.request('/admin', { as: 'mod' })).text();
    expect(page).toContain('action="/admin/intake"');
    const form = new FormData();
    form.set('paused', 'true');
    form.set('reason', 'maintenance');
    const posted = await registry.request('/admin/intake', { method: 'POST', as: 'mod', body: form });
    expect(posted.status).toBe(303);
    expect(await json(await registry.request('/v1/admin/intake', { as: 'mod' }))).toMatchObject({
      paused: true,
      reason: 'maintenance',
    });
    await setIntake({ paused: false });
  });
});

describe('preparations', () => {
  test('one at a time per publisher', async () => {
    const first = await steps.scannedDraft('quinn');
    const second = await steps.scannedDraft('quinn');
    expect((await declareAndPrepare('quinn', first)).status).toBe(202);
    const busy = await declareAndPrepare('quinn', second);
    expect(busy.status).toBe(429);
    expect(await json(busy)).toMatchObject({ code: 'too-many-jobs' });
    await registry.runBackground();
    expect((await declareAndPrepare('quinn', second)).status).toBe(202);
    await registry.runBackground();
  });

  test('a retried preparation waits for the publisher too', async () => {
    const first = await steps.scannedDraft('sage');
    const second = await steps.scannedDraft('sage');
    const job = await json(await declareAndPrepare('sage', first));
    const cancelled = await registry.request(`/v1/jobs/${job.id}/cancel`, { method: 'POST', as: 'sage', key: key() });
    expect(cancelled.status).toBe(200);
    expect((await declareAndPrepare('sage', second)).status).toBe(202);
    const retry = () => registry.request(`/v1/jobs/${job.id}/retry`, { method: 'POST', as: 'sage', key: key() });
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
    const row = await env.DB.prepare('select publisher_id, created_by_account_sub, created_at from drafts where id = ?')
      .bind(draft.id)
      .first<{ publisher_id: string; created_by_account_sub: string; created_at: number }>();
    const insert = env.DB.prepare(
      `insert into drafts (id, publisher_id, created_by_account_sub, generation, state, config_json, created_at, updated_at)
       values (?1, ?2, ?3, 1, 'DRAFT', '{}', ?4, ?4)`,
    );
    await env.DB.batch(
      Array.from({ length: DRAFT_QUOTA - 1 }, () =>
        insert.bind(crypto.randomUUID(), row!.publisher_id, row!.created_by_account_sub, row!.created_at),
      ),
    );
    const publisherId = await registry.artistOf('tess');
    const refused = await registry.request('/v1/drafts', {
      method: 'POST',
      as: 'tess',
      key: key(),
      json: { publisherId, config: { rights: WEB_ONLY } },
    });
    expect(refused.status).toBe(429);
    expect(await json(refused)).toMatchObject({ code: 'draft-quota' });
    // A day later the drafts no longer count.
    await env.DB.prepare('update drafts set created_at = created_at - ?2 where created_by_account_sub = ?1')
      .bind(row!.created_by_account_sub, DRAFT_QUOTA_WINDOW_MS)
      .run();
    expect((await newDraft('tess')).id).toBeTypeOf('string');
  });
});

describe('abortExpiredUploads', () => {
  test('aborts uploads left open past their expiry and returns an empty draft to DRAFT', async () => {
    const draft = await newDraft('rae');
    const session = await json(
      await registry.request(`/v1/drafts/${draft.id}/uploads`, {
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
    expect(await json(await registry.request(`/v1/drafts/${draft.id}`, { as: 'rae' }))).toMatchObject({
      state: 'DRAFT',
    });
    expect(await abortExpiredUploads(env, Date.parse(session.expiresAt))).toBe(0);
  });
});
