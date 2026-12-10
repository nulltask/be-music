import { appendFileSync } from 'node:fs';
import { zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import { draftSteps } from './test-support/drafts.ts';
import { bmpText, createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

// A measurement, not a check: `REGISTRY_PERF=1 pnpm exec vp test run packages/app-registry/src/pipeline-perf.test.ts`
// times the scan, the preparation and the publication of a draft of many keysounds with a delay added to every R2
// call and conversion, and counts the calls (docs/registry-spec.md section 5.4).
const ENABLED = process.env['REGISTRY_PERF'] === '1';
const R2_DELAY_MS = Number(process.env['REGISTRY_PERF_R2_MS'] ?? 20);
const SOUNDS = Number(process.env['REGISTRY_PERF_SOUNDS'] ?? 600);
const IMAGES = 20;

const calls: Record<string, number> = {};
function delayed(bucket: R2Bucket, label: string): R2Bucket {
  return new Proxy(bucket, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      if (typeof value !== 'function') return value;
      if (!['get', 'head', 'put'].includes(String(name))) return (value as () => unknown).bind(target);
      return async (...args: unknown[]) => {
        const key = `${label}.${String(name)}`;
        calls[key] = (calls[key] ?? 0) + 1;
        await new Promise((resolve) => setTimeout(resolve, R2_DELAY_MS));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
beforeAll(async () => {
  if (!ENABLED) return;
  const started = await startTestBindings();
  dispose = started.dispose;
  env = {
    ...started.env,
    STAGING: delayed(started.env.STAGING!, 'staging'),
    ARTIFACTS: delayed(started.env.ARTIFACTS!, 'artifacts'),
  };
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose?.());

const id = (n: number) => n.toString(36).toUpperCase().padStart(2, '0');

test.skipIf(!ENABLED)(
  'times the scan, the preparation and the publication',
  async () => {
    const steps = draftSteps(registry);
    const files: Record<string, string> = {};
    const lines = ['#TITLE Song', '#ARTIST Ann'];
    for (let n = 1; n <= SOUNDS; n += 1) {
      lines.push(`#WAV${id(n)} k${n}.wav`, `#${String((n % 900) + 1).padStart(3, '0')}11:${id(n)}`);
      // 0x7f00 bytes of data: every byte of the header's sizes is ASCII, so the file survives as text.
      files[`song/k${n}.wav`] = wavText(0x7f00 / 8, `k${n}-`);
    }
    for (let n = 1; n <= IMAGES; n += 1) {
      lines.push(`#BMP${id(n)} i${n}.bmp`);
      files[`song/i${n}.bmp`] = bmpText(24, `i${n}-`.repeat(4000));
    }
    for (let n = 1; n <= 4; n += 1) files[`song/c${n}.bms`] = [...lines, `#PLAYLEVEL ${n}`].join('\n');
    const rights = { originalDownload: true, webPlayback: true, derivatives: true, bemuseDistribution: true };

    const publisherId = await registry.artistOf('perf');
    const draft = await steps.json(
      await registry.request('/v0/drafts', {
        method: 'POST',
        as: 'perf',
        key: steps.key(),
        json: { publisherId, config: { rights } },
      }),
    );
    const entries = Object.entries(files);
    for (let start = 0; start < entries.length; start += 200) {
      const zip: Zippable = {};
      for (const [path, text] of entries.slice(start, start + 200)) {
        zip[path] = [new TextEncoder().encode(text), { level: 0 }];
      }
      const body = zipSync(zip);
      const sent = await registry.request(`/v0/drafts/${draft.id}/upload-bundles`, {
        method: 'POST',
        as: 'perf',
        headers: { 'content-type': 'application/zip', 'content-length': String(body.length) },
        body,
      });
      expect(sent.status).toBe(201);
    }
    const convert = registry.state.conversions;
    const original = convert.push.bind(convert);
    let conversions = 0;
    convert.push = (...items) => {
      conversions += items.length;
      return original(...items);
    };

    const phase = async (name: string, run: () => Promise<unknown>) => {
      for (const key of Object.keys(calls)) delete calls[key];
      conversions = 0;
      const started = performance.now();
      await run();
      const ms = Math.round(performance.now() - started);
      const total = Object.values(calls).reduce((sum, count) => sum + count, 0);
      const line = `PERF ${name}: ${ms} ms, ${total} R2 calls ${JSON.stringify(calls)}, ${conversions} conversions`;
      if (process.env['REGISTRY_PERF_OUT']) appendFileSync(process.env['REGISTRY_PERF_OUT'], `${line}\n`);
      else console.log(line);
    };

    await phase('scan', async () => {
      await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
        method: 'POST',
        as: 'perf',
        key: steps.key(),
        headers: { 'if-match': '"1"' },
      });
      await registry.runBackground();
    });
    const scanned = await steps.json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'perf' }));
    expect(scanned.state).toBe('SCANNED');
    await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
      method: 'POST',
      as: 'perf',
      key: steps.key(),
      json: { role: 'author', uses: rights, termsVersion: DEFAULT_TERMS_VERSION },
    });
    await phase('prepare', async () => {
      const started = await registry.request(`/v0/drafts/${draft.id}/prepare`, {
        method: 'POST',
        as: 'perf',
        key: steps.key(),
        headers: { 'if-match': `"${scanned.generation}"` },
      });
      expect(started.status).toBe(202);
      await registry.runBackground();
    });
    const ready = await steps.json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'perf' }));
    expect(ready.state).toBe('READY');
    await phase('publish', async () => {
      const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
        method: 'POST',
        as: 'perf',
        key: steps.key(),
        headers: { 'if-match': `"${ready.generation}"` },
        json: { visibility: 'public' },
      });
      expect(published.status).toBe(201);
    });
  },
  600_000,
);
