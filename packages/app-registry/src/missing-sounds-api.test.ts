import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  registry = createTestRegistry(bindings.env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const SILENT = '#TITLE Silent\n#ARTIST Ann\n#WAV01 gone.wav\n#00111:01';

const readDraft = async (as: string, id: string) => steps.json(await registry.request(`/v0/drafts/${id}`, { as }));
const accept = (as: string, id: string, generation: number) =>
  registry.request(`/v0/drafts/${id}/accept-missing-sounds`, {
    method: 'POST',
    as,
    headers: { 'if-match': `"${generation}"` },
  });

/** A draft its scan stopped: `scannedDraft` throws on one, so its ID comes from the author's list. */
async function stoppedDraft(as: string, files: Record<string, string>) {
  await expect(steps.scannedDraft(as, { files })).rejects.toThrow('scan: NEEDS_FIX');
  const { items } = await steps.json(await registry.request('/v0/drafts', { as }));
  return items[0].id as string;
}

test('publishes a draft whose only chart misses a sound once its author accepts that', async () => {
  const as = 'silent-ann';
  const id = await stoppedDraft(as, { 'a.bms': SILENT });
  expect((await accept('silent-other', id, 1)).status).toBe(404);
  expect((await accept(as, id, 9)).status).toBe(409);
  expect(await steps.json(await accept(as, id, 1))).toMatchObject({
    state: 'SCANNED',
    generation: 1,
    config: { missingSoundsAccepted: true },
  });
  // Accepting twice changes nothing.
  expect(await steps.json(await accept(as, id, 1))).toMatchObject({ state: 'SCANNED', generation: 1 });
  await registry.request(`/v0/drafts/${id}/rights-declarations`, {
    method: 'POST',
    as,
    key: steps.key(),
    json: { role: 'author', uses: WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
  });
  const started = await registry.request(`/v0/drafts/${id}/prepare`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': '"1"' },
  });
  expect(started.status).toBe(202);
  await registry.runBackground();
  expect((await readDraft(as, id)).state).toBe('READY');
  const { manifest, summary } = await steps.json(await registry.request(`/v0/drafts/${id}/prepared`, { as }));
  expect(manifest.charts).toEqual([expect.objectContaining({ resolutionComplete: true, missingSoundCount: 1 })]);
  expect(summary.excludedCharts).toEqual([]);
});

test('prepares a draft again when its left-out charts are accepted', async () => {
  const as = 'silent-ben';
  const files = { 'a.bms': TEST_CHART, 'b.bms': SILENT, 'kick.wav': 'RIFF' };
  const { id, generation } = await steps.readyDraft(as, { files });
  expect(await steps.json(await accept(as, id, generation))).toMatchObject({
    state: 'SCANNED',
    generation: generation + 1,
  });
});

test('refuses to accept whole files and files with other errors', async () => {
  const whole = await steps.scannedDraft('silent-cid');
  expect((await accept('silent-cid', whole.id, whole.generation)).status).toBe(409);
  const broken = await stoppedDraft('silent-dee', { 'a.bms': SILENT, 'b.bmson': '{ not json' });
  expect((await accept('silent-dee', broken, 1)).status).toBe(409);
  expect((await readDraft('silent-dee', broken)).state).toBe('NEEDS_FIX');
});

test('drops the acceptance when new files are scanned', async () => {
  const as = 'silent-eve';
  const id = await stoppedDraft(as, { 'a.bms': SILENT });
  await accept(as, id, 1);
  const bytes = new TextEncoder().encode(SILENT.replace('gone', 'lost'));
  const session = await steps.json(
    await registry.request(`/v0/drafts/${id}/uploads`, {
      method: 'POST',
      as,
      key: steps.key(),
      json: { path: 'b.bms', size: bytes.length },
    }),
  );
  await registry.request(`/v0/uploads/${session.id}/parts/1`, {
    method: 'PUT',
    as,
    headers: { 'content-length': String(bytes.length) },
    body: bytes,
  });
  await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: steps.key() });
  const { generation } = await readDraft(as, id);
  await registry.request(`/v0/drafts/${id}/inventory/commit`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${generation}"` },
  });
  await registry.runBackground();
  const draft = await readDraft(as, id);
  expect(draft.state).toBe('NEEDS_FIX');
  expect(draft.config.missingSoundsAccepted).toBeUndefined();
});
