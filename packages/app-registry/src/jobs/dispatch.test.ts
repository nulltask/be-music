import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from '../drafts/rights-model.ts';
import type { Env } from '../env.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { runJobStep } from './dispatch.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
});

afterAll(async () => {
  await dispose();
});

test('a job step hands back the job it queued instead of starting it, and that job runs as the next step', async () => {
  const steps = draftSteps(registry);
  const publisherId = await registry.artistOf('chain');
  const created = await registry.request('/v0/drafts', {
    method: 'POST',
    as: 'chain',
    key: steps.key(),
    json: { publisherId, config: { rights: WEB_ONLY } },
  });
  const draft = await steps.json(created);
  for (const [path, text] of Object.entries({ 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF' })) {
    const bytes = new TextEncoder().encode(text);
    const session = await steps.json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as: 'chain',
        key: steps.key(),
        json: { path, size: bytes.length },
      }),
    );
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as: 'chain',
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as: 'chain', key: steps.key() });
  }
  // The rights are declared before the scan, so the scan queues the preparation itself.
  const declared = await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as: 'chain',
    key: steps.key(),
    json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
  });
  expect(declared.status).toBeLessThan(300);
  await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
    method: 'POST',
    as: 'chain',
    key: steps.key(),
    headers: { 'if-match': '"1"' },
  });
  // The request's own background run is dropped: the steps below stand in for the Workflow.
  registry.state.background.length = 0;
  const scan = await env.DB.prepare(`select id from jobs where draft_id = ? and kind = 'scan'`)
    .bind(draft.id)
    .first<{ id: string }>();
  const deps = { now: registry.scanRunner.now, randomBytes: registry.scanRunner.randomBytes };

  const scanned = await runJobStep(env, scan!.id, deps);
  expect(scanned.outcome).toBe('succeeded');
  expect(scanned.queued).toHaveLength(1);
  const queued = await env.DB.prepare(`select kind, state from jobs where id = ?`).bind(scanned.queued[0]).first();
  expect(queued).toEqual({ kind: 'prepare', state: 'queued' });

  const prepared = await runJobStep(env, scanned.queued[0]!, deps);
  expect(prepared).toEqual({ outcome: 'succeeded', queued: [] });
  const ready = await steps.json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'chain' }));
  expect(ready.state).toBe('READY');
});
