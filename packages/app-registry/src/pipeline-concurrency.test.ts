import { sha256Hex } from '@be-music/shared-utils/hash';
import { zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import { R2_CONCURRENCY } from './jobs/runner.ts';
import { draftSteps, TEST_CHART } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

// The scan and the preparation read and copy a draft's files several at a time, as a Worker waits on R2. Staging is
// read only by the scan and, in the preparation, by the copy into the artifacts bucket.
const staging = { inFlight: 0, maxInFlight: 0, gets: 0 };
function counted(bucket: R2Bucket, calls?: typeof staging): R2Bucket {
  return new Proxy(bucket, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      if (!['get', 'head', 'put'].includes(String(name))) return (value as () => unknown).bind(target);
      return async (...args: unknown[]) => {
        if (calls !== undefined) {
          if (name === 'get') calls.gets += 1;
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
let registry: ReturnType<typeof createTestRegistry>;
beforeAll(async () => {
  const started = await startTestBindings();
  dispose = started.dispose;
  env = { ...started.env, STAGING: counted(started.env.STAGING!, staging), ARTIFACTS: counted(started.env.ARTIFACTS!) };
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

const SOUNDS = 24;
const id = (n: number) => n.toString(36).toUpperCase().padStart(2, '0');

test('the scan and the preparation read and copy several files at once and keep the inventory in order', async () => {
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
  Object.assign(staging, { inFlight: 0, maxInFlight: 0, gets: 0 });
  const started = await registry.request(`/v0/drafts/${draft.id}/prepare`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
  expect(started.status).toBe(202);
  await registry.runBackground();
  expect(staging.maxInFlight).toBe(R2_CONCURRENCY);
  // Each file is read from staging once, converted from those bytes, and the scan report once.
  expect(staging.gets).toBe(SOUNDS + 3);
  const { summary } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'fan' }));
  expect(summary).toMatchObject({ blobs: SOUNDS + 2, converted: { sounds: SOUNDS + 1 }, bemuse: { charts: 1 } });
  const recorded = await env.DB.prepare(`select count(*) as count from derived_files where kept is null`).first();
  expect(recorded).toEqual({ count: SOUNDS + 1 });

  // Another draft of the same files finds every conversion recorded and converts none again.
  const conversions = registry.state.conversions.filter((call) => call.recipeId.startsWith('web-')).length;
  const again = await steps.scannedDraft('fan', { files, rights });
  await registry.request(`/v0/drafts/${again.id}/rights-declarations`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    json: { role: 'author', uses: rights, termsVersion: DEFAULT_TERMS_VERSION },
  });
  await registry.request(`/v0/drafts/${again.id}/prepare`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    headers: { 'if-match': `"${again.generation}"` },
  });
  await registry.runBackground();
  const prepared = await steps.json(await registry.request(`/v0/drafts/${again.id}/prepared`, { as: 'fan' }));
  expect(prepared.summary).toMatchObject({ converted: { sounds: SOUNDS + 1 } });
  expect(registry.state.conversions.filter((call) => call.recipeId.startsWith('web-'))).toHaveLength(conversions);
});

test('the scan reads only the charts of files an upload bundle sent, whose SHA-256 the upload computed', async () => {
  const steps = draftSteps(registry);
  const publisherId = await registry.artistOf('bun');
  const draft = await steps.json(
    await registry.request('/v0/drafts', { method: 'POST', as: 'bun', key: steps.key(), json: { publisherId } }),
  );
  const files: Record<string, string> = { 'song/a.bms': TEST_CHART, 'song/kick.wav': wavText(200, 'kick') };
  for (let n = 0; n < 10; n += 1) files[`song/extra${n}.ogg`] = `OggS:${n}`;
  const zip: Zippable = {};
  for (const [path, text] of Object.entries(files)) zip[path] = [new TextEncoder().encode(text), { level: 0 }];
  const body = zipSync(zip);
  const sent = await registry.request(`/v0/drafts/${draft.id}/upload-bundles`, {
    method: 'POST',
    as: 'bun',
    headers: { 'content-type': 'application/zip', 'content-length': String(body.length) },
    body,
  });
  expect(sent.status).toBe(201);
  Object.assign(staging, { gets: 0 });
  await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
    method: 'POST',
    as: 'bun',
    key: steps.key(),
    headers: { 'if-match': '"1"' },
  });
  await registry.runBackground();
  expect(staging.gets).toBe(1);
  const { report } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/scan-report`, { as: 'bun' }));
  expect(
    Object.fromEntries((report.files as { path: string; sha256: string }[]).map((f) => [f.path, f.sha256])),
  ).toEqual(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, sha256Hex(text)])));
});
