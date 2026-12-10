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

/** A draft of `as` whose rights are declared and whose scan is queued, with nothing started; and the scan's job. */
async function queuedScan(as: string) {
  const steps = draftSteps(registry);
  const publisherId = await registry.artistOf(as);
  const created = await registry.request('/v0/drafts', {
    method: 'POST',
    as,
    key: steps.key(),
    json: { publisherId, config: { rights: WEB_ONLY } },
  });
  const draft = await steps.json(created);
  for (const [path, text] of Object.entries({ 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF' })) {
    const bytes = new TextEncoder().encode(text);
    const session = await steps.json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: steps.key(),
        json: { path, size: bytes.length },
      }),
    );
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: steps.key() });
  }
  // The rights are declared before the scan, so the scan queues the preparation itself.
  const declared = await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as,
    key: steps.key(),
    json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
  });
  expect(declared.status).toBeLessThan(300);
  await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': '"1"' },
  });
  // The request's own background run is dropped: the steps below stand in for the Workflow.
  registry.state.background.length = 0;
  const scan = await env.DB.prepare(`select id from jobs where draft_id = ? and kind = 'scan'`)
    .bind(draft.id)
    .first<{ id: string }>();
  return { steps, draft, scan: scan!.id };
}

test('a job step hands back the job it queued instead of starting it, and that job runs as the next step', async () => {
  const { steps, draft, scan } = await queuedScan('chain');
  const deps = { now: registry.scanRunner.now, randomBytes: registry.scanRunner.randomBytes };

  const scanned = await runJobStep(env, scan, deps);
  expect(scanned.outcome).toBe('succeeded');
  expect(scanned.queued).toHaveLength(1);
  const queued = await env.DB.prepare(`select kind, state from jobs where id = ?`).bind(scanned.queued[0]).first();
  expect(queued).toEqual({ kind: 'prepare', state: 'queued' });

  const prepared = await runJobStep(env, scanned.queued[0]!, deps);
  expect(prepared).toEqual({ outcome: 'succeeded', queued: [] });
  const ready = await steps.json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'chain' }));
  expect(ready.state).toBe('READY');
});

test('a job step hands back the job whose attempt failed, and the next step runs it again', async () => {
  const { steps, draft, scan } = await queuedScan('again');
  const deps = { now: registry.scanRunner.now, randomBytes: registry.scanRunner.randomBytes };
  const staging = env.STAGING!;
  const failing = new Proxy(staging, {
    get: (target, name) =>
      name === 'get'
        ? () => Promise.reject(new Error('R2 did not answer.'))
        : (Reflect.get(target, name) as (...args: unknown[]) => unknown).bind(target),
  });

  const failed = await runJobStep({ ...env, STAGING: failing }, scan, deps);
  expect(failed).toEqual({ outcome: 'retry', queued: [scan] });
  const job = await env.DB.prepare(`select state, attempts from jobs where id = ?`).bind(scan).first();
  expect(job).toEqual({ state: 'queued', attempts: 1 });

  const again = await runJobStep(env, failed.queued[0]!, deps);
  expect(again.outcome).toBe('succeeded');
  expect(again.queued).toHaveLength(1);
  expect(again.queued[0]).not.toBe(scan);
  const scanned = await steps.json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'again' }));
  expect(scanned.state).not.toBe('FAILED');
});
