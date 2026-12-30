import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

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

const BEMUSE = { webPlayback: true, derivatives: true, originalDownload: false, bemuseDistribution: true };
const SEVEN_KEYS = '#TITLE Song\n#WAV01 kick.wav\n#00111:01\n#00118:01';
const files = {
  'song/a.bms': SEVEN_KEYS,
  'song/dp.bms': '#TITLE Song\n#WAV01 kick.wav\n#00121:01',
  'song/dp 2.bms': '#TITLE Song\n#WAV01 kick.wav\n#00122:01',
  'song/nine.pms': '#TITLE Song\n#WAV01 kick.wav\n#00111:01',
  'song/kick.wav': 'RIFF',
};

/** What the draft's page says of the Bemuse export, its tags removed; `undefined` when it says nothing. */
async function shown(as: string, draftId: string, language = 'en') {
  const response = await registry.request(`/drafts/${draftId}`, { as, headers: { 'accept-language': language } });
  const [, part] = /<div[^>]*data-bemuse-export[^>]*>([\s\S]*?)<\/div>/.exec(await response.text()) ?? [];
  return part
    ?.replace(/<!--[\s\S]*?-->|<\/?code>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('the Bemuse export on the draft page', () => {
  test('says why each chart is left out, before and after publishing', async () => {
    const as = 'bemuse-view-ann';
    const draft = await steps.readyDraft(as, { rights: BEMUSE, files });
    const expected =
      'Bemuse Server gets 1 chart. Left out of Bemuse Server: ' +
      'Not a 5-key or 7-key chart: song/dp 2.bms, song/dp.bms Not a .bms, .bme or .bml file: song/nine.pms';
    expect(await shown(as, draft.id)).toBe(expected);
    expect(await shown(as, draft.id, 'ja')).toBe(
      'Bemuse Server で配信する譜面は 1 件です。 Bemuse Server で配信しない譜面: ' +
        '5 鍵・7 鍵の譜面ではない: song/dp 2.bms, song/dp.bms .bms・.bme・.bml ではない: song/nine.pms',
    );
    const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as,
      key: 'bemuse-view-publish',
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect(published.status).toBe(201);
    await registry.runBackground();
    expect(await shown(as, draft.id)).toBe(expected);
  });

  test('says why there is no export at all', async () => {
    const as = 'bemuse-view-ben';
    const draft = await steps.readyDraft(as, {
      rights: BEMUSE,
      files: { 'song/nine.pms': files['song/nine.pms'], 'song/kick.wav': 'RIFF' },
    });
    expect(await shown(as, draft.id)).toBe(
      'Bemuse Server gets none of the charts. Left out of Bemuse Server: Not a .bms, .bme or .bml file: song/nine.pms',
    );
    const kept = await steps.readyDraft(as, {
      rights: { ...BEMUSE, derivatives: false },
      files: { 'song/a.bms': SEVEN_KEYS, 'song/kick.wav': 'RIFF' },
    });
    expect(await shown(as, kept.id)).toBe(
      'Bemuse Server gets none of the charts: their sounds have to be converted to Ogg, and “File conversion and preview generation” is off.',
    );
  });

  test('says nothing when the rights do not ask for Bemuse', async () => {
    const as = 'bemuse-view-cid';
    const draft = await steps.readyDraft(as, { files });
    expect(await shown(as, draft.id)).toBeUndefined();
  });
});
