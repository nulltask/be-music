import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

const DASHBOARD = 'https://be-music.example';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, AUTH_ISSUER: `${DASHBOARD}/api/auth` };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const summaryOf = (as: string | undefined, origin = DASHBOARD) =>
  registry.request('/v0/me/summary', { ...(as === undefined ? {} : { as }), headers: { origin } });

describe('GET /v0/me/summary', () => {
  test("totals only the signed-in Account's work, for the Dashboard's origin alone", async () => {
    const draft = await steps.readyDraft('sam', { rights: WEB_ONLY });
    const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as: 'sam',
      key: 'summary-publish',
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect(published.status).toBe(201);
    await steps.scannedDraft('sam');
    await steps.scannedDraft('other');
    const artist = await registry.artistOf('sam');
    expect((await registry.request(`/v0/me/subscriptions/artist/${artist}`, { method: 'PUT', as: 'sam' })).status).toBe(
      201,
    );

    const response = await summaryOf('sam');
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(DASHBOARD);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      accountId: 'sam',
      drafts: { inProgress: 1, needsAttention: 0 },
      failedJobs: 0,
      published: { releases: 1, packages: 0, courses: 0, tables: 0 },
      openReports: 0,
      subscriptions: { total: 1, updated: 1 },
    });

    // An archived registration counts as neither in progress nor needing attention; its Release still does.
    await env.DB.prepare('update drafts set archived_at = 1 where publisher_id = ?').bind(artist).run();
    expect(await (await summaryOf('sam')).json()).toMatchObject({
      drafts: { inProgress: 0, needsAttention: 0 },
      published: { releases: 1 },
    });

    const elsewhere = await summaryOf('sam', 'https://evil.example');
    expect(elsewhere.headers.get('access-control-allow-origin')).toBeNull();
    expect(elsewhere.headers.get('vary')).toContain('origin');
  });

  test('answers a signed-out request with 401 the Dashboard can read', async () => {
    const response = await summaryOf(undefined);
    expect(response.status).toBe(401);
    expect(response.headers.get('access-control-allow-origin')).toBe(DASHBOARD);
    expect(await response.json()).toMatchObject({ code: 'sign-in-required' });
  });
});
