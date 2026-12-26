import { sha256Hex, sha256HexAsync } from '@be-music/shared-utils/hash';
import { zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import { R2_CONCURRENCY } from './jobs/runner.ts';
import { draftSteps, TEST_CHART } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

// The scan and the preparation read and copy a draft's files several at a time, as a Worker waits on R2. Staging is
// read only by the scan and, in the preparation, by the copy into the artifacts bucket.
const staging = { inFlight: 0, maxInFlight: 0, gets: 0, heads: 0 };
const artifacts = { inFlight: 0, maxInFlight: 0, gets: 0, heads: 0 };
function counted(bucket: R2Bucket, calls?: typeof staging): R2Bucket {
  return new Proxy(bucket, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      if (!['get', 'head', 'put'].includes(String(name))) return (value as () => unknown).bind(target);
      return async (...args: unknown[]) => {
        if (calls !== undefined) {
          if (name === 'get') calls.gets += 1;
          if (name === 'head') calls.heads += 1;
          calls.inFlight += 1;
          calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
        }
        try {
          // Longer than a call to R2 from a Worker takes, so that the calls that can overlap do on a loaded machine
          // too: the tests expect the peak to reach the limit exactly.
          await new Promise((resolve) => setTimeout(resolve, 25));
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
  env = {
    ...started.env,
    STAGING: counted(started.env.STAGING!, staging),
    ARTIFACTS: counted(started.env.ARTIFACTS!, artifacts),
  };
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

// Two rounds of reads at the R2 limit, and names whose sorted order is not the order they are numbered in.
const SOUNDS = 2 * R2_CONCURRENCY;
// For the tests that only need a prepared draft: a loaded machine multiplies the time each file takes.
const FEW_SOUNDS = 3;
const RIGHTS = { originalDownload: false, webPlayback: true, derivatives: true, bemuseDistribution: true };
const id = (n: number) => n.toString(36).toUpperCase().padStart(2, '0');

/**
 * A draft's files: a chart that plays `sounds` sounds and the kick. Every sound's bytes hold `name`, so a test that
 * gives its own finds no conversion another test recorded. Each test also needs its own Account, as `draftSteps` counts
 * its idempotency keys from one again.
 */
function songFiles(name: string, sounds: number): Record<string, string> {
  const files: Record<string, string> = {};
  const lines = [TEST_CHART];
  for (let n = 2; n <= sounds + 1; n += 1) {
    lines.push(`#WAV${id(n)} ${name}${n}.wav`, `#${String(n).padStart(3, '0')}11:${id(n)}`);
    files[`song/${name}${n}.wav`] = wavText(200, `${name}${n}-`);
  }
  files['song/a.bms'] = lines.join('\n');
  files['song/kick.wav'] = wavText(200, `kick-${name}`);
  return files;
}

const publish = (as: string, draft: { id: string; generation: number }, key: string) =>
  registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });

test('the scan and the preparation read and copy several files at once and keep the inventory in order', async () => {
  const files = songFiles('k', SOUNDS);
  const steps = draftSteps(registry);

  Object.assign(staging, { inFlight: 0, maxInFlight: 0 });
  Object.assign(staging, { gets: 0 });
  const draft = await steps.scannedDraft('fan', { files, rights: RIGHTS });
  // Each file came in one part and was hashed as it arrived, so the scan reads the chart alone.
  expect(staging.gets).toBe(1);
  const { report } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/scan-report`, { as: 'fan' }));
  const paths = (report.files as { path: string }[]).map((file) => file.path);
  expect(paths).toHaveLength(SOUNDS + 2);
  expect(paths).toEqual([...paths].sort());

  await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as: 'fan',
    key: steps.key(),
    json: { role: 'author', uses: RIGHTS, termsVersion: DEFAULT_TERMS_VERSION },
  });
  Object.assign(staging, { inFlight: 0, maxInFlight: 0, gets: 0 });
  Object.assign(artifacts, { gets: 0 });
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
  // What the preparation stored is read back from memory or a bundle at a time, never a request a file.
  expect(artifacts.gets).toBeLessThan(SOUNDS / 2);
  const { summary } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'fan' }));
  expect(summary).toMatchObject({ blobs: SOUNDS + 2, converted: { sounds: SOUNDS + 1 }, bemuse: { charts: 1 } });
  const recorded = await env.DB.prepare(`select count(*) as count from derived_files where kept is null`).first();
  // Each sound is converted twice: to Opus for the browser profile and to Vorbis for the download profile. The chart
  // names no preview, so one is made of it.
  expect(recorded).toEqual({ count: (SOUNDS + 1) * 2 + 1 });
});

test('another draft of the same files finds every conversion recorded and converts none again', async () => {
  const files = songFiles('r', FEW_SOUNDS);
  const steps = draftSteps(registry);
  const before = registry.state.conversions.length;
  await steps.readyDraft('rex', { files, rights: RIGHTS });
  const conversions = registry.state.conversions.length;
  expect(conversions - before).toBe((FEW_SOUNDS + 1) * 2);

  const again = await steps.readyDraft('rex', { files, rights: RIGHTS });
  const prepared = await steps.json(await registry.request(`/v0/drafts/${again.id}/prepared`, { as: 'rex' }));
  expect(prepared.summary).toMatchObject({ converted: { sounds: FEW_SOUNDS + 1 } });
  expect(registry.state.conversions).toHaveLength(conversions);
  // The recorded conversions are all in the artifacts bucket, so the draft can be published as one that made its own.
  expect((await publish('rex', again, steps.key())).status).toBe(201);
});

test('the publication checks that every blob of the release is stored, all of them at once up to the R2 limit', async () => {
  const steps = draftSteps(registry);
  const draft = await steps.readyDraft('pub', { files: songFiles('p', FEW_SOUNDS), rights: RIGHTS });
  Object.assign(artifacts, { inFlight: 0, maxInFlight: 0, heads: 0 });
  expect((await publish('pub', draft, steps.key())).status).toBe(201);
  // The small files are in bundles, so the release has a few blobs to check.
  expect(artifacts.heads).toBeGreaterThan(1);
  expect(artifacts.maxInFlight).toBe(Math.min(artifacts.heads, R2_CONCURRENCY));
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

test('the preparation makes the bundles from the files it read, without reading a blob back', async () => {
  const files = songFiles('b', SOUNDS);
  const rights = { ...RIGHTS, bemuseDistribution: false };
  const steps = draftSteps(registry);
  const draft = await steps.scannedDraft('pip', { files, rights });
  await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
    method: 'POST',
    as: 'pip',
    key: steps.key(),
    json: { role: 'author', uses: rights, termsVersion: DEFAULT_TERMS_VERSION },
  });
  artifacts.gets = 0;
  await registry.request(`/v0/drafts/${draft.id}/prepare`, {
    method: 'POST',
    as: 'pip',
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
  await registry.runBackground();
  // Each file was read once, from staging; the bundles came from those bytes. The one blob read is the chart, by the
  // fake Container that makes the preview.
  expect(artifacts.gets).toBe(1);
  const prepared = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'pip' }));
  expect(prepared.summary).toMatchObject({ profiles: ['native-web-opus', 'native-web'], bundles: 2 });

  // Each profile's bundle holds the bytes its assets name, at their offsets.
  const manifest = prepared.manifest as {
    profiles: {
      id: string;
      bundles: { id: string; blob: { sha256: string } }[];
      assets: {
        sourcePath: string;
        bundleSlice?: { bundleId: string; offset: number; length: number; sha256: string };
      }[];
    }[];
  };
  let slices = 0;
  for (const profile of manifest.profiles) {
    for (const { sourcePath, bundleSlice } of profile.assets) {
      if (bundleSlice === undefined) continue;
      const bundle = profile.bundles.find((candidate) => candidate.id === bundleSlice.bundleId)!;
      const whole = new Uint8Array(await (await env.ARTIFACTS!.get(`blobs/${bundle.blob.sha256}`))!.arrayBuffer());
      const slice = whole.subarray(bundleSlice.offset, bundleSlice.offset + bundleSlice.length);
      expect(await sha256HexAsync(slice), `${profile.id} ${sourcePath}`).toBe(bundleSlice.sha256);
      slices += 1;
    }
  }
  expect(slices).toBe(2 * (SOUNDS + 1));
});

test('the scan reads the files that arrived without a SHA-256 several at a time', async () => {
  const steps = draftSteps(registry);
  const publisherId = await registry.artistOf('parts');
  const draft = await steps.json(
    await registry.request('/v0/drafts', { method: 'POST', as: 'parts', key: steps.key(), json: { publisherId } }),
  );
  const files: Record<string, string> = { 'song/a.bms': TEST_CHART, 'song/kick.wav': wavText(200, 'kick') };
  for (let n = 0; n < 12; n += 1) files[`song/extra${n}.ogg`] = `OggS:${n}`;
  for (const [path, text] of Object.entries(files)) {
    const bytes = new TextEncoder().encode(text);
    const session = await steps.json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as: 'parts',
        key: steps.key(),
        json: { path, size: bytes.length },
      }),
    );
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as: 'parts',
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as: 'parts', key: steps.key() });
  }
  const hashed = await env.DB.prepare(`select sha256 from upload_sessions where draft_id = ? and path = ?`)
    .bind(draft.id, 'song/kick.wav')
    .first<{ sha256: string }>();
  expect(hashed?.sha256).toBe(await sha256HexAsync(new TextEncoder().encode(files['song/kick.wav']!)));
  // As a file of several parts arrives: no part is the whole file, so none gives its SHA-256.
  await env.DB.prepare(`update upload_sessions set sha256 = null where draft_id = ?`).bind(draft.id).run();
  Object.assign(staging, { inFlight: 0, maxInFlight: 0, gets: 0 });
  await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
    method: 'POST',
    as: 'parts',
    key: steps.key(),
    headers: { 'if-match': '"1"' },
  });
  await registry.runBackground();
  expect(staging.gets).toBe(Object.keys(files).length);
  expect(staging.maxInFlight).toBe(R2_CONCURRENCY);
  const { report } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/scan-report`, { as: 'parts' }));
  expect((report.files as { sha256: string }[]).every((file) => /^[0-9a-f]{64}$/.test(file.sha256))).toBe(true);
});
