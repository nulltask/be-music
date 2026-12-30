// "Reset settings" returns the options to their defaults, here and in the account's copy. The favourites, the lists of
// the library, the level edits, the picks and the records are the player's data, not options, and stay everywhere.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { DEFAULT_BGA_CAMERA_SETTINGS } from './bga-camera-settings.ts';
import { OptionSettingsSync } from './option-settings-sync.ts';
import {
  OPTION_SETTINGS_STORAGE_KEY,
  readPageOptionSettings,
  readStoredOptionSettings,
  writeOptionSettings,
  type OptionSettingsDocument,
  type RawOptionSettings,
} from './option-settings.ts';
import { readStoredCourseTableURLs, removedDefaultCourseTableURLs } from './course-table-import.ts';
import { BGACameraService } from './services/bga-camera.ts';
import { readStoredFavorites, storedFavorites } from './services/favorites-storage.ts';
import { LOCAL_OWNER, libraryKey, setLibraryOwner } from './services/library-owner.ts';
import { afterListsStored } from './services/stored-list.ts';

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
  };
}

const entriesOf = (storage: Storage): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: storage.length }, (_, index) => storage.key(index)!).map((key) => [
      key,
      storage.getItem(key)!,
    ]),
  );

/** The settings endpoint, which keeps one document: an account's write names the revision it was made on. */
class Server {
  public stored: OptionSettingsDocument | undefined;
  public online = true;
  /** Runs once, before the next write is looked at: what another device sends in between. */
  public beforeWrite: (() => void) | undefined;

  public readonly fetch = (async (_url: unknown, init?: RequestInit) => {
    if (!this.online) throw new TypeError('offline');
    if (init?.method === undefined)
      return this.stored ? Response.json(this.stored) : new Response(null, { status: 204 });
    this.beforeWrite?.();
    this.beforeWrite = undefined;
    const sent = JSON.parse(init.body as string) as OptionSettingsDocument;
    const base = new Headers(init.headers).get('be-music-settings-base');
    if (init.method === 'DELETE') {
      this.stored = { ...sent, updatedAt: Math.max(sent.updatedAt, (this.stored?.updatedAt ?? 0) + 1), settings: {} };
    } else {
      if (base !== null && this.stored && base !== String(this.stored.updatedAt))
        return Response.json({}, { status: 409 });
      if (!this.stored || sent.updatedAt > this.stored.updatedAt) this.stored = sent;
    }
    return Response.json(this.stored);
  }) as typeof fetch;

  /** What a device that is not open here does to the account's document. */
  public change(settings: RawOptionSettings): void {
    this.stored = {
      version: 0,
      updatedAt: (this.stored?.updatedAt ?? 0) + 1,
      settings: { ...this.stored?.settings, ...settings },
    };
  }
}

const TABLE = 'https://tables.example.com/insane.html';
const CATALOG = { kind: 'catalog', url: 'https://songs.example.com/catalog.json' };
const favorites = (...charts: string[]) => ({ music: ['song'], charts });
const LISTS = {
  courseTableURLs: [TABLE],
  removedDefaultCourseTableURLs: removedDefaultCourseTableURLs([TABLE]),
  bemuseServerURLs: ['https://songs.example.com/index.json'],
  externalSources: [CATALOG],
  folderOnlySourceURLs: [CATALOG.url],
  favorites: favorites('mine'),
};
const OPTIONS = { gauge: 'HARD', hiSpeed: 3, laneKeys: { '7': {} }, replayView: { graph: true } };

let clock = 0;
const visit = (storage: Storage, server: Server) =>
  new OptionSettingsSync({ storage, fetch: server.fetch, now: () => ++clock });
const document = (settings: RawOptionSettings): OptionSettingsDocument => ({
  version: 0,
  updatedAt: ++clock,
  settings,
});
const optionsOf = (settings: RawOptionSettings | undefined) =>
  Object.keys(OPTIONS).filter((option) => settings && option in settings);

beforeEach(() => {
  clock = 100;
});
afterEach(() => setLibraryOwner(undefined));

/** A browser whose page saved options and lists, and sent them. */
async function usedBrowser(owner: string, server = new Server()) {
  setLibraryOwner(owner);
  const storage = memory();
  const page = visit(storage, server);
  await page.reconcile();
  page.save(document({ ...OPTIONS, ...LISTS }));
  await page.flush();
  return { storage, server, page };
}

describe.each([LOCAL_OWNER, 'guest', 'account-a'])('a reset as %s', (owner) => {
  test('returns the options to their defaults and keeps the favourites and the lists', async () => {
    const { storage, server, page } = await usedBrowser(owner);
    await page.reset();
    const next = visit(storage, server);
    await next.reconcile();
    expect(optionsOf(readPageOptionSettings(storage))).toEqual([]);
    expect(readPageOptionSettings(storage)).toMatchObject(LISTS);
    expect(readStoredFavorites(storage)).toMatchObject(LISTS.favorites);
    expect(readStoredCourseTableURLs(storage)).toEqual([TABLE]);
    if (owner === LOCAL_OWNER) return;
    expect(optionsOf(server.stored?.settings)).toEqual([]);
    expect(server.stored?.settings).toMatchObject(LISTS);
  });

  test('touches no other key, and no other player’s', async () => {
    const { storage, page } = await usedBrowser(owner);
    const kept: Record<string, string> = {
      'be-music.chart-level-edits': '{"a":{"playLevel":12}}',
      [libraryKey('be-music.table-chart-picks')]: '["a"]',
      [libraryKey('be-music.library-membership')]: '{}',
      [libraryKey('be-music.kept-registry-charts')]: '[]',
      'be-music.chart-best-records': '{}',
      'be-music.dan-ranks': '{}',
      'be-music.player-totals': '{}',
      'be-music.bemuse-chunk-cache': '[]',
      'be-music.lang': 'ja',
      'be-music.a-key-added-later': 'x',
      'be-music.owner:account-b:be-music.option-settings': JSON.stringify(document({ ...OPTIONS, ...LISTS })),
      'other.key': 'x',
    };
    for (const [key, value] of Object.entries(kept)) storage.setItem(key, value);
    await page.reset();
    expect(entriesOf(storage)).toMatchObject(kept);
  });

  test('clears what is kept of an option outside the document', async () => {
    const { storage, page } = await usedBrowser(owner);
    writeOptionSettings(document({ masterVolume: 20, renderer: 'webgpu' }), storage);
    storage.setItem('be-music.hi-speed', '3');
    storage.setItem('be-music.bga-camera', '{"enabled":true}');
    storage.setItem('be-music.lr2-skin-config', '{"version":0,"skins":{}}');
    await page.reset();
    for (const key of ['volumes', 'renderer', 'hi-speed', 'bga-camera', 'lr2-skin-config'])
      expect(storage.getItem('be-music.' + key), key).toBeNull();
  });
});

test('a reset keeps a favourite that still waits to be stored, and no option that does', async () => {
  const { storage, page } = await usedBrowser(LOCAL_OWNER);
  // Another tab has the turn, so what is changed here waits.
  const turns: (() => unknown)[] = [];
  const request = (_name: string, _options: unknown, turn: () => unknown) =>
    new Promise<void>((resolve) => turns.push(() => resolve(turn() as undefined)));
  vi.stubGlobal('navigator', { locks: { request } });
  try {
    const camera = new BGACameraService({ mediaDevices: undefined, storage });
    camera.setMirror(!camera.settings.mirror);
    const marked = storedFavorites.change(() => favorites('mine', 'new'), storage);
    afterListsStored(() => page.save(document({ ...OPTIONS, ...LISTS, favorites: marked })));
    expect(turns).toHaveLength(2);
    expect(readStoredFavorites(storage)).toEqual(LISTS.favorites);
    await page.reset();
    for (const turn of turns) turn();
    expect(readPageOptionSettings(storage).favorites).toEqual(favorites('mine', 'new'));
    expect(readStoredFavorites(storage)).toEqual(favorites('mine', 'new'));
    expect(optionsOf(readPageOptionSettings(storage))).toEqual([]);
    expect(new BGACameraService({ mediaDevices: undefined, storage }).settings).toEqual(DEFAULT_BGA_CAMERA_SETTINGS);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('the other devices of an account', () => {
  test('lose their options at a reset, and none of their favourites', async () => {
    const { storage, server, page } = await usedBrowser('account-a');
    const phone = memory();
    await visit(phone, server).reconcile();
    // Marked on the phone since this browser last asked.
    const onPhone = visit(phone, server);
    onPhone.save(document({ ...OPTIONS, ...LISTS, favorites: favorites('mine', 'phone') }));
    await onPhone.flush();
    await page.reset();
    await visit(phone, server).reconcile();
    for (const settings of [server.stored?.settings, ...[storage, phone].map(readPageOptionSettings)]) {
      expect(settings?.favorites).toMatchObject(favorites('mine', 'phone'));
      expect(settings?.courseTableURLs).toEqual([TABLE]);
      expect(optionsOf(settings)).toEqual([]);
    }
  });

  test('do not bring the options back by a change made while the reset is on its way', async () => {
    const { storage, server, page } = await usedBrowser('account-a');
    server.beforeWrite = () => server.change({ favorites: favorites('mine', 'phone') });
    await page.reset();
    await visit(storage, server).reconcile();
    for (const settings of [server.stored?.settings, readPageOptionSettings(storage)]) {
      expect(settings?.favorites).toMatchObject(favorites('mine', 'phone'));
      expect(optionsOf(settings)).toEqual([]);
    }
  });

  test('keep the lists when an older version resets, and send them again', async () => {
    const { storage, server } = await usedBrowser('account-a');
    // It deletes the whole document.
    server.stored = { version: 0, updatedAt: server.stored!.updatedAt + 1, settings: {}, deleted: true };
    await visit(storage, server).reconcile();
    for (const settings of [server.stored.settings, readPageOptionSettings(storage)]) {
      expect(settings).toMatchObject(LISTS);
      expect(optionsOf(settings)).toEqual([]);
    }
  });
});

test.each(['guest', 'account-a'])(
  'a reset made offline as %s reaches the server with what was changed since',
  async (owner) => {
    const { storage, server, page } = await usedBrowser(owner);
    server.online = false;
    await page.reset();
    const next = visit(storage, server);
    await next.reconcile();
    expect(optionsOf(readPageOptionSettings(storage))).toEqual([]);
    // The gauge that was reset, picked again.
    next.save(
      document({ ...readStoredOptionSettings(storage)?.settings, gauge: 'HARD', favorites: favorites('mine', 'new') }),
    );
    await next.flush();
    if (owner === 'account-a') server.change({ favorites: favorites('mine', 'phone'), hiSpeed: 4 });
    server.online = true;
    await Promise.all([next.retryPendingEdits(), next.retryPendingEdits()]);
    for (const settings of [server.stored?.settings, readPageOptionSettings(storage)]) {
      expect(optionsOf(settings)).toEqual(['gauge']);
      expect(settings?.courseTableURLs).toEqual([TABLE]);
      expect(settings?.favorites?.valueOf()).toMatchObject(
        favorites('mine', ...(owner === 'account-a' ? ['phone'] : []), 'new'),
      );
    }
    // It is carried once: an option another device picks afterwards stays.
    if (owner === 'account-a') server.change({ hiSpeed: 5 });
    await visit(storage, server).reconcile();
    expect(server.stored?.settings.hiSpeed).toBe(owner === 'account-a' ? 5 : undefined);
  },
);

test('a reset an older version left unsent does not delete the lists from the server', async () => {
  const { server } = await usedBrowser('account-a');
  // It cleared the browser and kept this marker, to delete the document with.
  const storage = memory();
  storage.setItem(
    libraryKey('be-music.settings-reset-pending'),
    JSON.stringify({ version: 0, updatedAt: ++clock, settings: {}, deleted: true }),
  );
  await visit(storage, server).reconcile();
  for (const settings of [server.stored?.settings, readPageOptionSettings(storage)]) {
    expect(settings).toMatchObject(LISTS);
    expect(optionsOf(settings)).toEqual([]);
  }
});

test('the settings of earlier versions, which every owner shares, are reset with their lists left in place', async () => {
  setLibraryOwner('guest');
  const storage = memory();
  storage.setItem(OPTION_SETTINGS_STORAGE_KEY, JSON.stringify(document({ ...OPTIONS, ...LISTS })));
  await visit(storage, new Server()).reset();
  setLibraryOwner('account-new');
  expect(optionsOf(readPageOptionSettings(storage))).toEqual([]);
  expect(JSON.parse(storage.getItem(OPTION_SETTINGS_STORAGE_KEY)!).settings).toEqual(LISTS);
});
