// Two tabs of the player on one browser's storage: each is a page with its own copy of the settings, taken as it opened.
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { defaultCompressorTunings } from './compressor-tuning.ts';
import { mergeOptionEdits } from './option-settings-merge.ts';
import { OptionSettingsSync } from './option-settings-sync.ts';
import { optionSettingsDocument, readStoredOptionSettings, type OptionSettings } from './option-settings.ts';
import { LOCAL_OWNER, setLibraryOwner } from './services/library-owner.ts';

type Settings = Partial<OptionSettings>;

function memory(): Storage & { full: boolean } {
  const values = new Map<string, string>();
  return {
    full: false,
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new DOMException('full', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key) => void values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
  };
}

/** The settings endpoint of one account: a write names the revision it was made on, and an older one is refused. */
function accountServer() {
  const server = { stored: undefined as { updatedAt: number; settings: Settings; deleted?: true } | undefined };
  const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
  const doFetch = async (_url: unknown, init?: RequestInit): Promise<Response> => {
    if (init?.method === undefined) return server.stored ? reply(server.stored) : new Response(null, { status: 204 });
    const sent = JSON.parse(init.body as string);
    if (init.method === 'DELETE') server.stored = { ...sent, settings: {}, deleted: true };
    else {
      const base = Number(new Headers(init.headers).get('be-music-settings-base'));
      if (server.stored && server.stored.updatedAt !== base) return reply({}, 409);
      server.stored = sent;
    }
    return reply(server.stored);
  };
  return { server, doFetch: doFetch as typeof fetch };
}

/** A page of the player: it reads the stored settings over its defaults once, and saves all it has at each change. */
function openTab(storage: Storage, doFetch: typeof fetch = accountServer().doFetch) {
  const sync = new OptionSettingsSync({ storage, fetch: doFetch, now: () => 10 });
  const settings: Settings = {
    gauge: 'GROOVE',
    hiSpeed: 2,
    autoPlay: false,
    compressorTuning: defaultCompressorTunings(),
    laneKeys: {},
    ...readStoredOptionSettings(storage)?.settings,
  };
  // As `captureOptionSettings` does, it copies what it takes.
  const capture = () => optionSettingsDocument(structuredClone({ version: 0, updatedAt: 10, settings }))!;
  sync.open(capture());
  return {
    settings,
    sync,
    change(edit: Settings) {
      Object.assign(settings, edit);
      sync.save(capture());
    },
  };
}
const stored = (storage: Storage) => readStoredOptionSettings(storage)?.settings;

afterEach(() => setLibraryOwner(undefined));

describe.each([
  ['signed out', LOCAL_OWNER],
  ['signed in', 'account-a'],
])('two tabs, %s', (_name, owner) => {
  test('keep the options each changed', async () => {
    setLibraryOwner(owner);
    const storage = memory();
    const { server, doFetch } = accountServer();
    const [first, second] = [openTab(storage, doFetch), openTab(storage, doFetch)];
    first.change({ gauge: 'HARD' });
    second.change({ hiSpeed: 3 });
    first.change({ autoPlay: true });
    expect(stored(storage)).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
    await Promise.all([first.sync.flush(), second.sync.flush()]);
    expect(stored(storage)).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
    if (owner !== LOCAL_OWNER)
      expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
    // Neither page takes over the other's value, which would change a play in progress.
    expect(first.settings.hiSpeed).toBe(2);
    expect(second.settings.gauge).toBe('GROOVE');
  });

  test('the one that changed an option last decides it', () => {
    setLibraryOwner(owner);
    const storage = memory();
    const [first, second] = [openTab(storage), openTab(storage)];
    first.change({ gauge: 'HARD' });
    second.change({ gauge: 'EASY' });
    expect(stored(storage)?.gauge).toBe('EASY');
    first.change({ gauge: 'GROOVE' });
    expect(stored(storage)?.gauge).toBe('GROOVE');
  });

  test('a change after a reset in the other tab brings back nothing else', async () => {
    setLibraryOwner(owner);
    const storage = memory();
    const { doFetch } = accountServer();
    const second = openTab(storage, doFetch);
    second.change({ gauge: 'HARD', hiSpeed: 3 });
    await second.sync.flush();
    const first = openTab(storage, doFetch);
    await first.sync.reset();
    expect(stored(storage)).toBeUndefined();
    second.change({ autoPlay: true });
    await second.sync.flush();
    expect(stored(storage)).toMatchObject({ autoPlay: true });
    expect(stored(storage)).not.toHaveProperty('gauge');
    expect(stored(storage)).not.toHaveProperty('hiSpeed');
    expect(openTab(storage).settings).toMatchObject({ gauge: 'GROOVE', hiSpeed: 2, autoPlay: true });
  });
});

test('two tabs keep the tuning of the compressor each changed', () => {
  setLibraryOwner(LOCAL_OWNER);
  const storage = memory();
  const [first, second] = [openTab(storage), openTab(storage)];
  // The sliders write into the page's tuning, so the last save must not share it.
  first.settings.compressorTuning!.key.thresholdDb = -30;
  first.change({});
  second.settings.compressorTuning!.bgm.ratio = 8;
  second.change({});
  first.settings.compressorTuning!.key.kneeDb = 5;
  first.change({});
  const expected = defaultCompressorTunings();
  Object.assign(expected.key, { thresholdDb: -30, kneeDb: 5 });
  expected.bgm.ratio = 8;
  expect(stored(storage)?.compressorTuning).toEqual(expected);
  expect(JSON.parse(storage.getItem('be-music.compressor-tuning')!)).toEqual(expected);
});

test('a change that could not be stored is written with the next one', () => {
  setLibraryOwner(LOCAL_OWNER);
  const storage = memory();
  const [first, second] = [openTab(storage), openTab(storage)];
  second.change({ autoPlay: true });
  storage.full = true;
  first.change({ gauge: 'HARD' });
  expect(stored(storage)?.gauge).toBe('GROOVE');
  storage.full = false;
  first.change({ hiSpeed: 3 });
  expect(stored(storage)).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
});

test('the first document holds every setting', () => {
  setLibraryOwner(LOCAL_OWNER);
  const storage = memory();
  const tab = openTab(storage);
  tab.change({ gauge: 'HARD' });
  expect(stored(storage)).toEqual(tab.settings);
});

describe('mergeOptionEdits', () => {
  test('changes the lanes of a group together, and leaves the other groups', () => {
    const merged = mergeOptionEdits(
      { laneKeys: { beat: { '1': ['KeyA'] }, popn: { '1': ['KeyB'] } } },
      { laneKeys: { beat: { '1': ['KeyZ'] } } },
      { laneKeys: { beat: { '2': ['KeyX'] } } },
    );
    expect(merged.laneKeys).toEqual({ beat: { '2': ['KeyX'] }, popn: { '1': ['KeyB'] } });
    expect(mergeOptionEdits(merged, { laneKeys: { beat: { '2': ['KeyX'] } } }, { laneKeys: {} }).laneKeys).toEqual({
      popn: { '1': ['KeyB'] },
    });
  });

  test('changes START and SELECT together', () => {
    expect(
      mergeOptionEdits(
        { controlKeys: { '1P-start': ['KeyE'] } },
        { controlKeys: {} },
        { controlKeys: { '1P-start': ['KeyR'], '1P-select': ['KeyQ'] } },
      ).controlKeys,
    ).toEqual({ '1P-start': ['KeyR'], '1P-select': ['KeyQ'] });
    expect(
      mergeOptionEdits(
        { controlKeys: { '1P-start': ['KeyE'] } },
        { controlKeys: {} },
        { controlKeys: { '1P-select': ['KeyR'] } },
      ).controlKeys,
    ).toEqual({ '1P-select': ['KeyR'] });
  });

  test('takes the lists and favourites as they were read for this save', () => {
    const favorites = { music: ['m'], charts: [] };
    const before = { courseTableURLs: ['https://a.example/'], favorites };
    expect(mergeOptionEdits({ ...before, gauge: 'HARD' }, before, { courseTableURLs: [] })).toEqual({
      courseTableURLs: [],
      gauge: 'HARD',
    });
    expect(mergeOptionEdits({}, before, before)).toEqual(before);
  });
});
