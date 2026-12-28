import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { relayOver } from './storage/relay.ts';
import { draftSteps, TEST_CHART } from './test-support/drafts.ts';
import { bmpText, createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

// With the relays bound (src/storage/relay.ts), a preparation hands its small reads and writes to them, and a
// publication its checks; the job's own invocation is left with the few calls that are large or single.
const direct: Record<string, number> = {};
const relayed: Record<string, number> = {};
function counted(bucket: R2Bucket, label: string, calls: Record<string, number>): R2Bucket {
  return new Proxy(bucket, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      if (!['get', 'head', 'put'].includes(String(name))) return (value as () => unknown).bind(target);
      return (...args: unknown[]) => {
        const key = `${label}.${String(name)}`;
        calls[key] = (calls[key] ?? 0) + 1;
        return (value as (...a: unknown[]) => unknown).apply(target, args);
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
  const relay = relayOver(
    counted(started.env.STAGING!, 'staging', relayed),
    counted(started.env.ARTIFACTS!, 'artifacts', relayed),
  );
  env = {
    ...started.env,
    STAGING: counted(started.env.STAGING!, 'staging', direct),
    ARTIFACTS: counted(started.env.ARTIFACTS!, 'artifacts', direct),
    BLOB_RELAY: { idFromName: (name) => name as unknown as DurableObjectId, get: () => relay },
  };
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

const SOUNDS = 30;
const id = (n: number) => n.toString(36).toUpperCase().padStart(2, '0');

test('a preparation and a publication go through the relays, and deliver the same release', async () => {
  const files: Record<string, string> = { 'song/bg.bmp': bmpText(24) };
  const lines = [TEST_CHART, '#BMP01 bg.bmp'];
  for (let n = 2; n <= SOUNDS + 1; n += 1) {
    lines.push(`#WAV${id(n)} k${n}.wav`, `#${String(n).padStart(3, '0')}11:${id(n)}`);
    files[`song/k${n}.wav`] = wavText(200, `k${n}-`);
  }
  files['song/a.bms'] = lines.join('\n');
  files['song/kick.wav'] = wavText(200, 'kick');
  const rights = { originalDownload: true, webPlayback: true, derivatives: true, bemuseDistribution: true };
  const steps = draftSteps(registry);
  const count = Object.keys(files).length;

  const draft = await steps.readyDraft('relay', { files, rights });
  // Every file is copied by a relay, and every conversion stored by one: two a sound, two the image.
  expect(relayed['staging.get']).toBe(count);
  // Each of the three profiles also stores a zero-byte reference for each asset.
  expect(relayed['artifacts.put']).toBe(count + (SOUNDS + 1) * 2 + 2 + 3 * (SOUNDS + 2));
  // The job itself reads the scan report, and stores the few large objects: bundles, ZIPs, the Bemuse export.
  expect(direct['staging.get']).toBe(2);
  expect(direct['artifacts.put']).toBeLessThan(count);
  const { summary } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'relay' }));
  expect(summary).toMatchObject({ blobs: count, converted: { sounds: SOUNDS + 1, images: 1 }, bemuse: { charts: 1 } });

  for (const key of Object.keys(relayed)) delete relayed[key];
  for (const key of Object.keys(direct)) delete direct[key];
  const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as: 'relay',
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(published.status).toBe(201);
  // The release's blobs are checked by the relays, not one by one from the request.
  expect(relayed['artifacts.head']).toBeGreaterThan(count);
  expect(direct['artifacts.head']).toBeUndefined();

  // A blob that is gone is still found missing.
  const again = await steps.readyDraft('relay', {
    files: { ...files, 'song/extra.wav': wavText(200, 'extra') },
    rights,
  });
  const { manifest } = await steps.json(await registry.request(`/v0/drafts/${again.id}/prepared`, { as: 'relay' }));
  const blob = (manifest.blobs as { sha256: string }[] | undefined)?.[0]?.sha256;
  const gone = await env.DB.prepare(`select sha256 from upload_sessions where draft_id = ? and path = ?`)
    .bind(again.id, 'song/extra.wav')
    .first<{ sha256: string }>();
  await env.ARTIFACTS!.delete(`blobs/${gone?.sha256 ?? blob}`);
  const refused = await registry.request(`/v0/drafts/${again.id}/publish`, {
    method: 'POST',
    as: 'relay',
    key: steps.key(),
    headers: { 'if-match': `"${again.generation}"` },
    json: { visibility: 'public' },
  });
  expect(refused.status).toBe(409);
  expect(((await refused.json()) as { code?: string; type?: string }).code ?? '').toContain('artifact-missing');
  // Two preparations and a publication: 21 to 32 s on the CI's runners with coverage, over the 30 s a test has.
}, 120_000);
