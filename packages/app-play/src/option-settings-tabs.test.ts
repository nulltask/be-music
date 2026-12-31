// Pages of the player that share settings: tabs on one browser's storage, devices of one account, and accounts on one
// browser. Each page has its own copy of the settings, taken as it opened.
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { defaultCompressorTunings } from './compressor-tuning.ts';
import { mergeOptionEdits } from './option-settings-merge.ts';
import { OptionSettingsSync } from './option-settings-sync.ts';
import {
  optionSettingsDocument,
  readPageOptionSettings,
  readStoredOptionSettings,
  writeOptionSettings,
  type OptionSettings,
} from './option-settings.ts';
import { LOCAL_OWNER, storageKey, setLibraryOwner } from './services/library-owner.ts';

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

const syncOf = (storage: Storage, doFetch: typeof fetch) =>
  new OptionSettingsSync({ storage, fetch: doFetch, now: () => 10 });

/** A page of the player: it reads the stored settings over its defaults once, and saves all it has at each change. */
function openTab(
  storage: Storage,
  doFetch: typeof fetch = accountServer().doFetch,
  sync: OptionSettingsSync = syncOf(storage, doFetch),
) {
  const settings: Settings = {
    gauge: 'GROOVE',
    hiSpeed: 2,
    autoPlay: false,
    compressorTuning: defaultCompressorTunings(),
    laneKeys: {},
    ...readPageOptionSettings(storage),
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

/** A visit, as `main.ts` starts one: the account's copy comes in before the page reads the settings. */
async function visit(storage: Storage, doFetch: typeof fetch) {
  const sync = syncOf(storage, doFetch);
  await sync.reconcile();
  return openTab(storage, doFetch, sync);
}

const offline: typeof fetch = async () => {
  throw new TypeError('offline');
};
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
    for (const option of ['gauge', 'hiSpeed', 'autoPlay']) expect(stored(storage)).not.toHaveProperty(option);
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

describe('two devices of one account', () => {
  async function devices(settings: Settings = {}) {
    setLibraryOwner('account-a');
    const { server, doFetch } = accountServer();
    server.stored = { version: 0, updatedAt: 5, settings: { gauge: 'GROOVE', hiSpeed: 2, ...settings } } as never;
    return { server, doFetch, here: memory(), there: memory() };
  }

  test('keep the options each changed', async () => {
    const { server, doFetch, here, there } = await devices();
    const [first, second] = [await visit(here, doFetch), await visit(there, doFetch)];
    first.change({ gauge: 'HARD' });
    await first.sync.flush();
    second.change({ hiSpeed: 3 });
    await second.sync.flush();
    expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
    expect(stored(there)).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
    expect((await visit(here, doFetch)).settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
  });

  test('keep them when one of the devices was offline', async () => {
    const { server, doFetch, here, there } = await devices();
    await visit(here, doFetch);
    await visit(there, doFetch);
    const away = await visit(there, offline);
    away.change({ hiSpeed: 3 });
    await away.sync.flush();
    const first = await visit(here, doFetch);
    for (const gauge of ['EASY', 'HARD'] as const) {
      first.change({ gauge });
      await first.sync.flush();
    }
    expect((await visit(there, doFetch)).settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
    expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
  });

  test('the last to reach the server decides an option both changed', async () => {
    const { server, doFetch, here, there } = await devices();
    const [first, second] = [await visit(here, doFetch), await visit(there, doFetch)];
    second.change({ gauge: 'EASY' });
    first.change({ gauge: 'HARD', hiSpeed: 4 });
    await first.sync.flush();
    await second.sync.flush();
    expect(server.stored?.settings).toMatchObject({ gauge: 'EASY', hiSpeed: 4 });
  });

  test('keep the settings of a skin and of a compressor each changed', async () => {
    const { server, doFetch, here, there } = await devices({
      skinSettings: { test: { glow: true, offset: 1 } },
      compressorTuning: defaultCompressorTunings(),
    });
    const [first, second] = [await visit(here, doFetch), await visit(there, doFetch)];
    first.settings.compressorTuning!.key.thresholdDb = -30;
    first.change({ skinSettings: { test: { glow: false, offset: 1 }, other: { theme: 'light' } } });
    await first.sync.flush();
    second.settings.compressorTuning!.bgm.ratio = 8;
    second.change({ skinSettings: { test: { glow: true, offset: 5 } } });
    await second.sync.flush();
    expect(server.stored?.settings.skinSettings).toEqual({
      test: { glow: false, offset: 5 },
      other: { theme: 'light' },
    });
    expect(server.stored?.settings.compressorTuning).toMatchObject({ key: { thresholdDb: -30 }, bgm: { ratio: 8 } });
  });

  test('keep an edit made while the one before it is being merged', async () => {
    const { server, doFetch, here, there } = await devices();
    const [first, second] = [await visit(here, doFetch), await visit(there, doFetch)];
    first.change({ gauge: 'HARD' });
    await first.sync.flush();
    second.change({ hiSpeed: 3 });
    const sent = second.sync.flush();
    second.change({ autoPlay: true });
    await sent;
    await second.sync.flush();
    expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
    expect(stored(there)).toMatchObject({ gauge: 'HARD', hiSpeed: 3, autoPlay: true });
  });

  test('a new device that could not load the settings sends only what was changed on it', async () => {
    const { server, doFetch, here } = await devices({ gauge: 'HARD', hiSpeed: 4 });
    const page = openTab(here, doFetch);
    expect(page.settings.gauge).toBe('GROOVE');
    page.change({ hiSpeed: 3 });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 3 });
  });

  test('an edit that could not be sent goes out when the browser is online again', async () => {
    const { server, doFetch, here } = await devices();
    let online = true;
    const page = await visit(here, (...request) => (online ? doFetch : offline)(...request));
    online = false;
    page.change({ gauge: 'HARD' });
    await page.sync.flush();
    expect(server.stored?.settings.gauge).toBe('GROOVE');
    online = true;
    await page.sync.retryPendingEdits();
    expect(server.stored?.settings.gauge).toBe('HARD');
  });

  test('without a full checkpoint from this version, the newer document has the options', async () => {
    const { server, doFetch, here } = await devices({ gauge: 'EASY' });
    const checkpoint = { version: 0, updatedAt: 1, settings: { favorites: undefined, externalSources: [] } };
    here.setItem(storageKey('be-music.settings-acknowledged'), JSON.stringify(checkpoint));
    writeOptionSettings({ version: 0, updatedAt: 3, settings: { gauge: 'HARD', hiSpeed: 3 } }, here);
    const page = await visit(here, doFetch);
    expect(page.settings).toMatchObject({ gauge: 'EASY', hiSpeed: 2 });
    // That visit left one, so the next change merges.
    server.stored = { ...server.stored!, updatedAt: 50, settings: { ...server.stored!.settings, autoPlay: true } };
    page.change({ gauge: 'HARD' });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({ gauge: 'HARD', hiSpeed: 2, autoPlay: true });
  });
});

// A device that still runs the version before an option, a choice or a kind of source came.
describe('an older version, beside a device with a newer one', () => {
  const newer = {
    newOption: { level: 3 },
    gauge: 'NEW-GAUGE',
    hiSpeed: 2,
    replayView: { tempo: true, newPart: true },
    actionKeys: { 'new.action': ['KeyE'] },
    externalSources: [
      { url: 'https://a.example.com/catalog.json', kind: 'catalog' },
      { url: 'https://b.example.com/new.json', kind: 'new' },
    ],
    folderOnlySourceURLs: ['https://b.example.com/new.json'],
    favorites: { music: ['m'], charts: [], courses: ['c'], tables: ['t'] },
  };

  /** What this version changes on a page, with the lists as it reads them. */
  async function older() {
    setLibraryOwner('account-a');
    const { server, doFetch } = accountServer();
    const put = (updatedAt: number, settings: object) => {
      server.stored = { version: 0, updatedAt, settings } as never;
    };
    put(5, newer);
    const storage = memory();
    return { server, put, doFetch, storage, page: await visit(storage, doFetch) };
  }

  test('reads its own options only', async () => {
    const { page } = await older();
    expect(page.settings).toMatchObject({ gauge: 'GROOVE', hiSpeed: 2, favorites: { music: ['m'], courses: ['c'] } });
    expect(page.settings.externalSources).toEqual([newer.externalSources[0]]);
    expect(page.settings).not.toHaveProperty('newOption');
  });

  test('keeps what it cannot read when it changes another option', async () => {
    const { server, page, storage } = await older();
    page.change({ hiSpeed: 3 });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({ ...newer, hiSpeed: 3 });
    expect(stored(storage)).toMatchObject({ ...newer, hiSpeed: 3 });
  });

  test('keeps the parts it cannot read of an option it changes', async () => {
    const { server, page } = await older();
    page.change({
      replayView: { ...page.settings.replayView!, tempo: false },
      favorites: { music: [], charts: ['new'], courses: ['c'] },
      externalSources: [],
      folderOnlySourceURLs: [],
    });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({
      replayView: { tempo: false, newPart: true },
      favorites: { music: [], charts: ['new'], courses: ['c'], tables: ['t'] },
      externalSources: [newer.externalSources[1]],
      folderOnlySourceURLs: newer.folderOnlySourceURLs,
    });
  });

  test('replaces a choice it cannot read once the player picks another', async () => {
    const { server, page } = await older();
    page.change({ gauge: 'HARD' });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({ ...newer, gauge: 'HARD' });
  });

  test('keeps what the newer device changed while both were being edited', async () => {
    const { server, put, page } = await older();
    const settings = {
      ...newer,
      newOption: { level: 4 },
      externalSources: [newer.externalSources[1], { url: 'https://c.example.com/new.json', kind: 'new' }],
      favorites: { ...newer.favorites, tables: ['t', 'u'] },
    };
    put(30, settings);
    page.change({ hiSpeed: 3 });
    await page.sync.flush();
    expect(server.stored?.settings).toMatchObject({ ...settings, hiSpeed: 3 });
  });

  test('keeps them where nothing tells which side changed an option', async () => {
    const { server, doFetch } = await older();
    const storage = memory();
    const checkpoint = { version: 0, updatedAt: 1, settings: { externalSources: [] } };
    storage.setItem(storageKey('be-music.settings-acknowledged'), JSON.stringify(checkpoint));
    writeOptionSettings({ version: 0, updatedAt: 9, settings: { hiSpeed: 3 } }, storage);
    await visit(storage, doFetch);
    expect(server.stored?.settings).toMatchObject({ newOption: { level: 3 }, gauge: 'NEW-GAUGE', hiSpeed: 3 });
  });
});

describe.each([
  ['signed out', LOCAL_OWNER],
  ['signed in', 'account-a'],
])('beside a document of a later version, %s', (_name, owner) => {
  const later = JSON.stringify({ version: 2, updatedAt: 99, settings: { gauge: 'NEW-SHAPE' } });

  /** The storage of a browser whose settings a newer player wrote, with what it holds under each key. */
  function newerBrowser() {
    setLibraryOwner(owner);
    const storage = memory();
    storage.setItem(storageKey('be-music.option-settings'), later);
    const keys = () => Array.from({ length: storage.length }, (_, index) => storage.key(index)!);
    return { storage, contents: () => Object.fromEntries(keys().map((key) => [key, storage.getItem(key)])) };
  }

  /** An account whose requests are counted. */
  function countedServer() {
    const { server, doFetch } = accountServer();
    const requests: unknown[] = [];
    const counted: typeof fetch = (...request) => {
      requests.push(request);
      return doFetch(...request);
    };
    return { server, requests, doFetch: counted };
  }

  test('a change stays in memory: nothing is stored and nothing is sent', async () => {
    const { storage, contents } = newerBrowser();
    const { requests, doFetch } = countedServer();
    const before = contents();
    const page = await visit(storage, doFetch);
    page.change({ gauge: 'HARD', masterVolume: 20, favorites: { music: ['m'], charts: [], courses: [] } });
    await page.sync.flush();
    await page.sync.retryPendingEdits();
    expect(page.settings.gauge).toBe('HARD');
    expect(contents()).toEqual(before);
    expect(requests).toEqual([]);
  });

  test('one that arrives while the page is open stops its saves', async () => {
    setLibraryOwner(owner);
    const storage = memory();
    const { server, doFetch } = accountServer();
    const page = await visit(storage, doFetch);
    page.change({ gauge: 'HARD' });
    await page.sync.flush();
    const sent = structuredClone(server.stored);
    storage.setItem(storageKey('be-music.option-settings'), later);
    page.change({ gauge: 'EASY' });
    await page.sync.flush();
    expect(storage.getItem(storageKey('be-music.option-settings'))).toBe(later);
    expect(server.stored).toEqual(sent);
  });

  test('a reset leaves it, and asks the server for nothing', async () => {
    const { storage } = newerBrowser();
    storage.setItem('be-music.volumes', '{"master":20}');
    const { requests, doFetch } = countedServer();
    const page = await visit(storage, doFetch);
    await page.sync.reset();
    expect(storage.getItem(storageKey('be-music.option-settings'))).toBe(later);
    expect(storage.getItem(storageKey('be-music.settings-reset-pending'))).toBeNull();
    expect(storage.getItem('be-music.volumes')).toBeNull();
    expect(requests).toEqual([]);
  });

  test('one of a version from before versions started at 0 is replaced', async () => {
    const { storage } = newerBrowser();
    storage.setItem(storageKey('be-music.option-settings'), later.replace('"version":2', '"version":1'));
    const page = await visit(storage, accountServer().doFetch);
    page.change({ gauge: 'HARD' });
    expect(stored(storage)?.gauge).toBe('HARD');
  });
});

test("an account's settings do not reach the next account on the browser", async () => {
  const storage = memory();
  const [a, b] = [accountServer(), accountServer()];
  setLibraryOwner('account-a');
  const first = await visit(storage, a.doFetch);
  first.settings.compressorTuning!.bgm.ratio = 7;
  first.change({ gauge: 'HARD', hiSpeed: 4, skinSettings: { test: { glow: false } }, masterVolume: 20 });
  await first.sync.flush();

  setLibraryOwner('account-b');
  const second = await visit(storage, b.doFetch);
  expect(second.settings).toEqual({
    gauge: 'GROOVE',
    hiSpeed: 2,
    autoPlay: false,
    compressorTuning: defaultCompressorTunings(),
    laneKeys: {},
  });
  second.change({ autoPlay: true });
  await second.sync.flush();
  expect(b.server.stored?.settings).toEqual({ ...second.settings });

  setLibraryOwner('account-a');
  expect((await visit(storage, a.doFetch)).settings).toEqual(first.settings);
});

describe('mergeOptionEdits', () => {
  test('changes the settings of a skin one by one, and drops a skin that was reset', () => {
    const before = { skinSettings: { a: { glow: true, offset: 1 }, b: { glow: true } } };
    const theirs = { skinSettings: { a: { glow: true, offset: 2 }, b: { glow: false }, c: { glow: true } } };
    expect(mergeOptionEdits(theirs, before, { skinSettings: { a: { glow: false, offset: 1 } } }).skinSettings).toEqual({
      a: { glow: false, offset: 2 },
      c: { glow: true },
    });
  });

  test('keeps an option the document of an older version does not have', () => {
    expect(mergeOptionEdits({ gauge: 'HARD' }, { gauge: 'GROOVE' }, { hiSpeed: 3 })).toEqual({
      gauge: 'HARD',
      hiSpeed: 3,
    });
  });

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
