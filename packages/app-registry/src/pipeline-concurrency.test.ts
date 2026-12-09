import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import { R2_CONCURRENCY } from './jobs/runner.ts';
import { draftSteps, TEST_CHART } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

// The scan and the preparation read and copy a draft's files several at a time, as a Worker waits on R2. Staging is
// read only by the scan and, in the preparation, by the copy into the artifacts bucket.
const staging = { inFlight: 0, maxInFlight: 0 };
function counted(bucket: R2Bucket, calls?: typeof staging): R2Bucket {
  return new Proxy(bucket, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      if (!['get', 'head', 'put'].includes(String(name))) return (value as () => unknown).bind(target);
      return async (...args: unknown[]) => {
        if (calls !== undefined) {
          calls.inFlight += 1;
          calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
        }
        try {
          // As long as a call to R2 from a Worker takes, give or take, so calls overlap when they can.
          await new Promise((resolve) => setTimeout(resolve, 2));
          return await (value as (...a: unknown[]) => unknown).apply(target, args);
        } finally {
          if (calls !== undefined) calls.inFlight -= 1;
        }
      };
    },
  });
}

let env: Env;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const started = await startTestBindings();
  dispose = started.dispose;
  env = { ...started.env, STAGING: counted(started.env.STAGING!, staging), ARTIFACTS: counted(started.env.ARTIFACTS!) };
}, 60_000);
afterAll(() => dispose());

const SOUNDS = 24;
const id = (n: number) => n.toString(36).toUpperCase().padStart(2, '0');

test('the scan and the preparation read and copy several files at once and keep the inventory in order', async () => {
  const registry = createTestRegistry(env);
  const files: Record<string, string> = {};
  const lines = [TEST_CHART];
  for (let n = 2; n <= SOUNDS + 1; n += 1) {
    lines.push(`#WAV${id(n)} k${n}.wav`, `#${String(n).padStart(3, '0')}11:${id(n)}`);
    files[`song/k${n}.wav`] = wavText(200, `k${n}-`);
  }
  files['song/a.bms'] = lines.join('\n');
  files['song/kick.wav'] = wavText(200, 'kick');
  const rights = { originalDownload: false, webPlayback: true, derivatives: true, bemuseDistribution: true };
  const steps = draftSteps(registry);

  Object.assign(staging, { inFlight: 0, maxInFlight: 0 });
  const draft = await steps.scannedDraft('fan', { files, rights });
  expect(staging.maxInFlight).toBe(R2_CONCURRENCY);
  const { report } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/scan-report`, { as: 'fan' }));
  const paths = (report.files as { path: string }[]).map((file) => file.path);
  expect(paths).toHaveLength(SOUNDS + 2);
  expect(paths).toEqual([...paths].sort());

  await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    json: { role: 'author', uses: rights, termsVersion: DEFAULT_TERMS_VERSION },
  });
  Object.assign(staging, { inFlight: 0, maxInFlight: 0 });
  const started = await registry.request(`/v0/drafts/${draft.id}/prepare`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
  expect(started.status).toBe(202);
  await registry.runBackground();
  expect(staging.maxInFlight).toBe(R2_CONCURRENCY);
  const { summary } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'fan' }));
  expect(summary).toMatchObject({ blobs: SOUNDS + 2, converted: { sounds: SOUNDS + 1 }, bemuse: { charts: 1 } });
});
