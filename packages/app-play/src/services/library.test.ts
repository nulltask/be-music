import { BEMUSE_SERVER_URLS_STORAGE_KEY } from '../bemuse-server.ts';
import { strToU8, zipSync } from 'fflate';
import { md5HexOfBytes, readDropEntries, type BrowserChartCollection } from '@be-music/player-browser/collection';
import type { SceneKind, SelectScene } from '@be-music/player-browser/host';
import type { BrowseSnapshot, LibraryChart, LibraryCourse, LibraryFolder } from '@be-music/player-scene-model';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { COURSE_TABLE_URLS_STORAGE_KEY, DEFAULT_COURSE_TABLE_URLS } from '../course-table-import.ts';
import { LibraryService } from './library.ts';
import type { LibraryServiceOptions } from './library-options.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import { LIBRARY_SUBSCRIPTIONS_PATH } from './registry-library.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));

// The loading overlay draws with Lit, which needs a DOM: a load here only reports its progress to it.
vi.mock('../loading-overlay.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../loading-overlay.ts')>()),
  applyLoadProgress: () => {},
}));

const MD5 = ['a', 'b', 'c', 'd', 'e', 'f', '1'].map((digit) => digit.repeat(32));

const TABLE_PAGE = 'https://table.example/insane/table.html';
const TABLE_HEADER = 'https://table.example/insane/header.json';

/** A difficulty table's header with one course. */
function tableHeader(fields: { name?: string } = { name: 'Insane' }): string {
  return JSON.stringify({ ...fields, course: [[{ name: 'Dan 1', md5: [MD5[0]] }]] });
}

/** An LR2 `.lr2crs` course list with one course of `stages` stages. */
function lr2CourseList(title: string, stages: number): string {
  const header = `${'0'.repeat(10)}0${'0'.repeat(21)}`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<courselist>',
    '  <course>',
    `    <title>${title}</title>`,
    '    <line>7</line>',
    '    <type>0</type>',
    `    <hash>${header}${MD5.slice(0, stages).join('')}</hash>`,
    '  </course>',
    '</courselist>',
    '',
  ].join('\n');
}

/** A dropped file, at `path` inside the drop. */
function dropped(path: string, text: string): File {
  const file = new File([text], path.split('/').at(-1)!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

function fakeElement(): HTMLDivElement {
  const classes = new Set<string>();
  return {
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      contains: (name: string) => classes.has(name),
      toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
    },
    setAttribute: () => {},
    style: {},
    textContent: '',
  } as unknown as HTMLDivElement;
}

/** `localStorage` as the course-table import sees it through `window`. */
function stubStorage(entries: Record<string, string> = {}): Map<string, string> {
  const values = new Map(Object.entries(entries));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
  });
  return values;
}

/**
 * `fetch` answering each URL of `pages` with its text, and rejecting the rest as a blocked request does. A request
 * through the same-origin proxy answers for the URL it carries.
 */
function stubFetch(pages: Record<string, string>): ReturnType<typeof vi.fn> {
  const fetch = vi.fn(async (url: string) => {
    const page = pages[proxiedURL(url)];
    if (page === undefined) throw new TypeError('Failed to fetch');
    return new Response(page);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** The URLs `fetch` was asked for, leaving out the Library's subscriptions and session, which a signed-out test lacks. */
function requestedURLs(fetch: ReturnType<typeof vi.fn>): string[] {
  return fetch.mock.calls
    .map(([url]) => url as string)
    .filter((url) => {
      const { pathname } = new URL(url, 'http://localhost');
      return pathname !== LIBRARY_SUBSCRIPTIONS_PATH && pathname !== '/api/auth/get-session';
    });
}

/** The URL a `/__url-load-proxy?url=` request carries, else the URL itself. */
function proxiedURL(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname === '/__url-load-proxy' ? (parsed.searchParams.get('url') ?? url) : url;
}

/**
 * The course folders as the select screen reaches them: the root's, with the Be-Music Registry folder's difficulty
 * tables and course kinds in its place.
 */
function listedCourseFolders(collection: BrowserChartCollection): LibraryFolder[] {
  return (collection.courseFolders ?? []).flatMap((folder) =>
    folder.label === 'Be-Music Registry'
      ? (folder.folders ?? []).flatMap((group) => group.folders ?? [group])
      : [folder],
  );
}

/** The course folder labelled `label`, wherever the select screen lists it. */
const courseFolderOf = (collection: BrowserChartCollection, label: string): LibraryFolder | undefined =>
  listedCourseFolders(collection).find((folder) => folder.label === label);

function harness(overrides: Partial<LibraryServiceOptions> = {}) {
  const statuses: string[] = [];
  const shown: BrowserChartCollection[] = [];
  const showing: { current: SceneKind | undefined } = { current: 'select' };
  const elements = {
    shell: fakeElement(),
    loadingOverlay: fakeElement(),
    loadingLabel: fakeElement(),
    loadingBarFill: fakeElement(),
    loadingCounter: fakeElement(),
  };
  const options: LibraryServiceOptions = {
    elements,
    resolveChartHashes: async () => undefined,
    courseMaker: { courses: [] },
    scoreboardCaches: new ScoreboardCaches(),
    showDiscovery: () => {},
    selectView: () => undefined,
    showing: () => showing.current,
    setStatus: (text) => {
      statuses.push(text);
    },
    showSelect: async () => {
      shown.push(library.collection);
    },
    leaveSelect: async () => false,
    browseTo: vi.fn(),
    startReplayReplayFromFile: vi.fn(async () => {}),
    loadTheme: vi.fn(async () => {}),
    loadBeatorajaTheme: vi.fn(async () => {}),
    playSkins: () => ({}),
    selectSkin: () => undefined,
    resultSkin: () => undefined,
    beatorajaTheme: () => undefined,
    skinFamily: () => 'default',
    restoreSkin: vi.fn(),
    confirmSkinDrop: vi.fn(async (families) => [...families][0]),
    applyDroppedSkin: vi.fn(),
    ...overrides,
  };
  const library = new LibraryService(options);
  const folders = (): string[] => listedCourseFolders(library.collection).map((folder) => folder.label);
  return { library, options, statuses, shown, showing, elements, folders };
}

beforeEach(() => {
  // The drop log reports what a load skipped; the tests check what the library did instead.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LibraryService difficulty tables', () => {
  test('a reload of the folders reads the remembered tables again, with no folder loaded', async () => {
    stubStorage({ [COURSE_TABLE_URLS_STORAGE_KEY]: JSON.stringify([TABLE_PAGE]) });
    const fetch = stubFetch({
      [TABLE_PAGE]: '<meta name="bmstable" content="header.json">',
      [TABLE_HEADER]: tableHeader(),
    });
    const { library, statuses, shown, folders } = harness();
    await library.reloadCharts();
    expect(statuses).not.toContain('No folders to reload');
    expect(requestedURLs(fetch).map(proxiedURL)).toEqual([TABLE_PAGE, TABLE_HEADER]);
    // Asked as revalidations, so an unchanged table comes back as a 304.
    const tables = fetch.mock.calls.filter(([url]) => [TABLE_PAGE, TABLE_HEADER].includes(proxiedURL(url as string)));
    expect(tables.map(([, init]) => (init as RequestInit | undefined)?.cache)).toEqual(['no-cache', 'no-cache']);
    // The Registry's library is read again with them.
    expect(fetch.mock.calls.map(([url]) => url as string)).toContainEqual(
      expect.stringContaining(LIBRARY_SUBSCRIPTIONS_PATH),
    );
    expect(folders()).toContain('Insane');
    expect(shown).toHaveLength(1);
  });

  test('a table imported with the select screen up lists its courses there in place, where the player is', async () => {
    stubStorage();
    stubFetch({ [TABLE_PAGE]: '<meta name="bmstable" content="header.json">', [TABLE_HEADER]: tableHeader() });
    const position = { folderPath: ['pack'] };
    const view = { snapshot: vi.fn(() => position), setLibrary: vi.fn(), restore: vi.fn() };
    const { library, shown, folders } = harness({ selectView: () => view as unknown as SelectScene });
    await library.importCourseTables([TABLE_PAGE], true);
    expect(folders()).toContain('Insane');
    expect(view.setLibrary).toHaveBeenCalledExactlyOnceWith(library.collection);
    expect(view.restore).toHaveBeenCalledExactlyOnceWith(position);
    // Showing the screen anew would begin a navigation, and a chart picked meanwhile would not play.
    expect(shown).toEqual([]);
  });

  test("lists a table's courses by its URL, remembers the URL when asked, and shows the select screen again", async () => {
    const stored = stubStorage();
    stubFetch({ [TABLE_PAGE]: '<meta name="bmstable" content="header.json">', [TABLE_HEADER]: tableHeader() });
    const { library, statuses, shown, folders } = harness();
    const before = library.collection;
    await library.importCourseTables([TABLE_PAGE], true);
    expect(statuses).toEqual(['Fetching course table…', 'Course table: Insane (1 courses)']);
    expect(folders()).toContain('Insane');
    // The table is listed in the Be-Music Registry folder's Difficulty Table folder, not at the root.
    const registry = library.collection.courseFolders![0]!;
    expect(registry.label).toBe('Be-Music Registry');
    expect(
      registry.folders!.find((folder) => folder.label === 'Difficulty Table')!.folders!.map(({ label }) => label),
    ).toEqual(['Insane']);
    // A new library, so the select screen takes it as one rather than redrawing the old one.
    expect(library.collection).not.toBe(before);
    expect(shown).toEqual([library.collection]);
    // The first remembered table joins the well-known ones, which were the list until then.
    expect(JSON.parse(stored.get(COURSE_TABLE_URLS_STORAGE_KEY)!)).toEqual([...DEFAULT_COURSE_TABLE_URLS, TABLE_PAGE]);

    // The same table imported again replaces its folder.
    await library.importCourseTables([TABLE_PAGE], false);
    expect(folders().filter((label) => label === 'Insane')).toHaveLength(1);
  });

  test("removes an imported table's courses by its URL, keeping a group another URL still imports", async () => {
    stubStorage();
    stubFetch({ [TABLE_PAGE]: '<meta name="bmstable" content="header.json">', [TABLE_HEADER]: tableHeader() });
    const { library, folders } = harness();
    const changed = vi.fn();
    library.onCourseTablesChange(changed);
    expect(
      await library.importCourseTables([TABLE_PAGE, TABLE_HEADER, 'https://nowhere.example/t.html'], false),
    ).toEqual([TABLE_PAGE, TABLE_HEADER]);
    expect(library.courseTableLabel(TABLE_PAGE)).toBe('Insane');
    expect(changed).toHaveBeenCalledTimes(2);
    // The page and its header are one table: removing one URL keeps the other's folder.
    await library.removeCourseTable(TABLE_PAGE);
    expect(library.courseTableLabel(TABLE_PAGE)).toBeUndefined();
    expect(folders()).toContain('Insane');
    await library.removeCourseTable(TABLE_HEADER);
    expect(folders()).not.toContain('Insane');
    // A URL that never imported changes nothing.
    await library.removeCourseTable('https://nowhere.example/t.html');
    expect(changed).toHaveBeenCalledTimes(4);
  });

  test('imports a table without remembering it, and leaves a play, decide or result screen up', async () => {
    const stored = stubStorage();
    stubFetch({ [TABLE_HEADER]: tableHeader() });
    const { library, shown, showing, elements, folders } = harness();
    elements.shell.classList.add('playing');
    await library.importCourseTables([TABLE_HEADER], false);
    expect(folders()).toContain('Insane');
    expect(shown).toEqual([]);
    elements.shell.classList.remove('playing');
    for (const kind of ['decide', 'result'] as const) {
      showing.current = kind;
      await library.importCourseTables([TABLE_HEADER], false);
    }
    expect(shown).toEqual([]);
    expect(stored.has(COURSE_TABLE_URLS_STORAGE_KEY)).toBe(false);
  });

  test('says how to import a table whose site cannot be read from here, and lists nothing', async () => {
    const stored = stubStorage();
    stubFetch({});
    const { library, statuses, shown } = harness();
    const before = library.collection;
    await library.importCourseTables([TABLE_PAGE], true);
    expect(statuses.at(-1)).toMatch(/Save the table’s header file .* and drop it here instead/u);
    expect(library.collection).toBe(before);
    expect(shown).toEqual([]);
    expect(stored.has(COURSE_TABLE_URLS_STORAGE_KEY)).toBe(false);
  });

  test('imports the tables of an earlier visit again once the first select screen is up', async () => {
    // No Bemuse servers: the defaults would load first.
    stubStorage({
      [COURSE_TABLE_URLS_STORAGE_KEY]: JSON.stringify([TABLE_HEADER]),
      [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]',
    });
    const fetch = stubFetch({ [TABLE_HEADER]: tableHeader() });
    const { library, folders } = harness();
    let ready!: () => void;
    const loaded = library.autoLoad(
      'https://demo.example/',
      new Promise<void>((resolve) => {
        ready = resolve;
      }),
    );
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
    ready();
    await loaded;
    expect(requestedURLs(fetch).map(proxiedURL)).toEqual([TABLE_HEADER]);
    expect(folders()).toContain('Insane');
  });
});

describe('LibraryService difficulty tables on the Registry', () => {
  const REGISTRY_HEADER = 'https://registry.be-music.app/tables/insane/header.json';
  const resolveURL = `https://registry.be-music.app/v0/charts/resolve?md5=${MD5[0]}`;
  const MANIFEST = 'https://registry.be-music.app/v0/releases/r1/manifest';
  const tableCourse = (library: LibraryService) =>
    library.collection.courseFolders![0]!.folders!.find((folder) => folder.label === 'Difficulty Table')!.folders![0]!
      .courses![0]!;

  test('a course whose missing stages the Registry delivers carries their releases', async () => {
    stubStorage();
    vi.stubGlobal('location', { hostname: 'play.be-music.app', href: 'https://play.be-music.app/' });
    const fetch = stubFetch({
      [REGISTRY_HEADER]: tableHeader(),
      [resolveURL]: JSON.stringify({ items: [{ sha256: 'a'.repeat(64), release: { manifestURL: MANIFEST } }] }),
    });
    const { library } = harness();
    await library.importCourseTables([REGISTRY_HEADER], false);
    await vi.waitFor(() => expect(tableCourse(library).registryReleases).toEqual([MANIFEST]));
    expect(tableCourse(library).playable).toBe(false);
    expect(requestedURLs(fetch).filter((url) => url.includes('/v0/charts/resolve'))).toEqual([resolveURL]);
  });

  test('a table from elsewhere is not looked up on the Registry', async () => {
    stubStorage();
    vi.stubGlobal('location', { hostname: 'play.be-music.app', href: 'https://play.be-music.app/' });
    const fetch = stubFetch({
      [TABLE_PAGE]: '<meta name="bmstable" content="header.json">',
      [TABLE_HEADER]: tableHeader(),
    });
    const { library } = harness();
    await library.importCourseTables([TABLE_PAGE], false);
    await Promise.resolve();
    expect(tableCourse(library).registryReleases).toBeUndefined();
    expect(requestedURLs(fetch).some((url) => url.includes('/v0/charts/resolve'))).toBe(false);
  });
});

describe('LibraryService missing course stages', () => {
  const TABLE_DATA = 'https://table.example/insane/data.json';
  const header = JSON.stringify({
    name: 'Insane',
    data_url: 'data.json',
    course: [[{ name: 'Dan 1', md5: [MD5[0]] }]],
  });
  const songs = JSON.stringify([{ md5: MD5[0], title: 'Song A', url: 'https://venue.example/a' }]);
  const courseOf = (library: LibraryService): LibraryCourse =>
    courseFolderOf(library.collection, 'Insane')!.courses![0]!;

  test("looks a missing stage's pages up in its table's song list, fetched once", async () => {
    stubStorage();
    const fetch = stubFetch({ [TABLE_HEADER]: header, [TABLE_DATA]: songs });
    const { library } = harness();
    await library.importCourseTables([TABLE_HEADER], false);
    const course = courseOf(library);
    expect(course.playable).toBe(false);
    const expected = [{ stage: 1, title: 'Song A', links: [{ kind: 'song', href: 'https://venue.example/a' }] }];
    expect(await library.findMissingCourseStages(course)).toEqual(expected);
    expect(await library.findMissingCourseStages(course)).toEqual(expected);
    expect(fetch.mock.calls.map(([url]) => proxiedURL(url as string))).toEqual([TABLE_HEADER, TABLE_DATA]);
  });

  test("titles a focused course's missing stages by its table's song list, for every course of the table", async () => {
    stubStorage();
    const fetch = stubFetch({ [TABLE_HEADER]: header, [TABLE_DATA]: songs });
    const { library } = harness();
    await library.importCourseTables([TABLE_HEADER], false);
    expect(courseOf(library).stages.map((stage) => stage.title)).toEqual(['course 1']);
    await library.titleMissingCourseStages(courseOf(library));
    expect(courseOf(library).stages.map((stage) => stage.title)).toEqual(['Song A']);
    // The definition keeps the table's own title: only what the select screen shows changes.
    expect(courseOf(library).definition.stages[0]!.title).toBe('course 1');
    await library.titleMissingCourseStages(courseOf(library));
    await library.findMissingCourseStages(courseOf(library));
    expect(fetch.mock.calls.map(([url]) => proxiedURL(url as string))).toEqual([TABLE_HEADER, TABLE_DATA]);
  });

  test('lists the stages without pages when the song list cannot be fetched, and asks again next time', async () => {
    stubStorage();
    const fetch = stubFetch({ [TABLE_HEADER]: header });
    const { library } = harness();
    await library.importCourseTables([TABLE_HEADER], false);
    const course = courseOf(library);
    expect(await library.findMissingCourseStages(course)).toEqual([{ stage: 1, title: 'course 1', links: [] }]);
    await library.findMissingCourseStages(course);
    expect(fetch.mock.calls.map(([url]) => proxiedURL(url as string))).toEqual([TABLE_HEADER, TABLE_DATA, TABLE_DATA]);
  });
});

describe('LibraryService well-known difficulty tables', () => {
  // A stored empty list is what earlier builds left with every Options save (and synced to the account).
  test.each([
    ['a first visit', {}],
    ['a visit with an empty list stored', { [COURSE_TABLE_URLS_STORAGE_KEY]: '[]' }],
  ])('imports the well-known tables on %s, through the same-origin proxy', async (_visit, stored) => {
    // No Bemuse servers: their defaults would load first.
    stubStorage({ ...stored, [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]' });
    vi.stubGlobal('location', { href: 'https://play.example/' });
    const fetch = stubFetch({ [DEFAULT_COURSE_TABLE_URLS[0]!]: tableHeader() });
    const { library, folders } = harness();
    await library.autoLoad('https://play.example/', Promise.resolve());
    const requested = requestedURLs(fetch);
    expect(requested.map(proxiedURL)).toEqual(DEFAULT_COURSE_TABLE_URLS);
    expect(requested.every((url) => url.startsWith('https://play.example/__url-load-proxy?url='))).toBe(true);
    // The tables that could not be fetched are skipped; the one that answered lists its courses.
    expect(folders()).toContain('Insane');
  });
});

describe('LibraryService drops', () => {
  test("reads a dropped table header under the table's name, or its folder's when it has none", async () => {
    const { library, shown, folders } = harness();
    await library.processIncomingFiles([dropped('tables/insane/header.json', tableHeader())]);
    expect(folders()).toContain('Insane');
    await library.processIncomingFiles([dropped('tables/overjoy/header.json', tableHeader({}))]);
    expect(folders()).toContain('overjoy');
    expect(shown).toHaveLength(2);
  });

  test('leaves a header.json that is no table header to the other loaders', async () => {
    const { library, options, shown, folders } = harness();
    await library.processIncomingFiles([dropped('pack/header.json', JSON.stringify({ name: 'Not a table' }))]);
    expect(folders()).toEqual([]);
    expect(shown).toEqual([]);
    expect(options.loadTheme).not.toHaveBeenCalled();
  });

  test('loads remembered skins without asking for a drop decision', async () => {
    const { library, options } = harness();
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')], { startup: true });
    expect(options.confirmSkinDrop).not.toHaveBeenCalled();
    expect(options.loadTheme).toHaveBeenCalledOnce();
    expect(options.restoreSkin).toHaveBeenCalledWith(new Set(['lr2']));
    expect(options.applyDroppedSkin).not.toHaveBeenCalled();
  });

  test('reconnects a folder without a prompt, a jump or a replay started', async () => {
    const { library, options, shown } = harness();
    await library.processIncomingFiles(
      [
        dropped('pack/a.bms', '#TITLE A\n#BPM 120\n#00111:01\n'),
        dropped('theme/select.lr2skin', '#INFORMATION,5,Example'),
        dropped('pack/old.bmplay.json', '{}'),
      ],
      { reconnect: true },
    );
    expect(library.collection.charts).toHaveLength(1);
    expect(options.confirmSkinDrop).not.toHaveBeenCalled();
    expect(options.restoreSkin).toHaveBeenCalledWith(new Set(['lr2']));
    expect(options.browseTo).not.toHaveBeenCalled();
    expect(options.startReplayReplayFromFile).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  test('leaves a play on the stage when a folder is reconnected during it', async () => {
    const { library, options, shown } = harness({ showing: () => 'play' });
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')], {
      reconnect: true,
    });
    expect(options.restoreSkin).toHaveBeenCalledOnce();
    expect(shown).toEqual([]);
  });

  test('counts the skins of a folder listed from its snapshot as loading until they are restored', async () => {
    const { library, options } = harness({ skinFamily: () => 'lr2' });
    let after!: () => void;
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')], {
      startup: true,
      readAuxiliaryAfter: new Promise((resolve) => (after = resolve)),
    });
    expect(library.startupSkins.pending).toBe(true);
    after();
    await library.startupSkins.loaded();
    expect(options.restoreSkin).toHaveBeenCalledOnce();
  });

  test('offers a standalone JSON theme by its skin header instead of requiring a skin/ ancestor', async () => {
    const confirmSkinDrop = vi.fn(async () => 'beatoraja' as const);
    const { library, options } = harness({ confirmSkinDrop });
    await library.processIncomingFiles([
      dropped('My Theme/select.json', JSON.stringify({ type: 5, name: 'Theme', w: 1280, h: 720, destination: [] })),
    ]);
    expect(confirmSkinDrop).toHaveBeenCalledWith(new Set(['beatoraja']));
    expect(options.loadBeatorajaTheme).toHaveBeenCalledOnce();
    expect(options.applyDroppedSkin).toHaveBeenCalledWith('beatoraja');
  });

  test.each(['{"name":"pack metadata"}', '{broken', '{"type":0,"name":"settings","w":0,"h":720}'])(
    'keeps unrelated standalone JSON out of skin detection: %s',
    async (text) => {
      const confirmSkinDrop = vi.fn(async () => undefined);
      const { library, options } = harness({ confirmSkinDrop });
      await library.processIncomingFiles([dropped('pack/info.json', text)]);
      expect(confirmSkinDrop).toHaveBeenCalledWith(new Set());
      expect(options.loadBeatorajaTheme).not.toHaveBeenCalled();
    },
  );

  test('loads a skin while its confirmation remains unanswered', async () => {
    let answer!: (family: undefined) => void;
    const pending = new Promise<undefined>((resolve) => {
      answer = resolve;
    });
    const { library, options } = harness({ confirmSkinDrop: () => pending });
    const loading = library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')]);
    await vi.waitFor(() => expect(options.loadTheme).toHaveBeenCalledOnce());
    expect(options.applyDroppedSkin).not.toHaveBeenCalled();
    answer(undefined);
    await loading;
    expect(options.applyDroppedSkin).not.toHaveBeenCalled();
  });

  test('canceling a skin-only drop keeps it loaded without applying it', async () => {
    const confirmSkinDrop = vi.fn(async () => undefined);
    const { library, options, shown } = harness({ confirmSkinDrop });
    const before = library.collection;
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')]);
    expect(confirmSkinDrop).toHaveBeenCalledWith(new Set(['lr2']));
    expect(library.collection).toBe(before);
    expect(options.loadTheme).toHaveBeenCalledOnce();
    expect(options.loadBeatorajaTheme).not.toHaveBeenCalled();
    expect(options.applyDroppedSkin).not.toHaveBeenCalled();
    expect(shown).toEqual([before]);
  });

  test('applies the confirmed skin before showing select', async () => {
    const order: string[] = [];
    const { library, options } = harness({
      loadTheme: vi.fn(async () => {
        order.push('load');
      }),
      applyDroppedSkin: vi.fn(async () => {
        order.push('apply');
      }),
      showSelect: async () => {
        order.push('show');
      },
    });
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')]);
    expect(options.applyDroppedSkin).toHaveBeenCalledWith('lr2');
    expect(order).toEqual(['load', 'apply', 'show']);
  });

  test('a skin dropped during a play applies the skin and leaves the play up', async () => {
    const { library, options, shown, showing } = harness();
    showing.current = 'play';
    await library.processIncomingFiles([dropped('theme/select.lr2skin', '#INFORMATION,5,Example')]);
    expect(options.applyDroppedSkin).toHaveBeenCalledWith('lr2');
    expect(options.loadTheme).toHaveBeenCalledOnce();
    expect(shown).toEqual([]);
  });

  test('reads a course file that lists more than five stages as the five LR2 plays, and says so', async () => {
    const { library, statuses, shown, folders } = harness();
    await library.processIncomingFiles([dropped('seven-stages.lr2crs', lr2CourseList('SEVEN', 7))]);
    expect(folders()).toContain('seven-stages');
    expect(courseFolderOf(library.collection, 'seven-stages')?.courses?.[0]?.stages).toHaveLength(5);
    expect(statuses).toEqual([
      'seven-stages.lr2crs: 1 course(s) list more than 5 stages; LR2 plays only the first 5, so the rest were left out',
    ]);
    expect(shown).toHaveLength(1);
  });

  test('a course file that holds no course changes nothing', async () => {
    const { library, shown } = harness();
    const before = library.collection;
    await library.processIncomingFiles([dropped('empty.lr2crs', '<courselist></courselist>')]);
    expect(library.collection).toBe(before);
    expect(shown).toEqual([]);
  });

  test('replays a replay dropped on its own, and loads nothing else', async () => {
    const { library, options, shown } = harness();
    const replay = dropped('run.bmplay.json', '{}');
    await library.processIncomingFiles([replay]);
    expect(options.startReplayReplayFromFile).toHaveBeenCalledWith(replay);
    expect(options.loadTheme).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
  });
});

describe('LibraryService made courses', () => {
  test('relists the course folders as a new library and keeps the select screen where it was', async () => {
    const navigation = { folderPath: ['MY COURSES'] } as unknown as BrowseSnapshot;
    const view = { snapshot: vi.fn(() => navigation), setLibrary: vi.fn(), restore: vi.fn() };
    const { library } = harness({ selectView: () => view as unknown as SelectScene });
    const before = library.collection;
    await library.refreshMadeCourses();
    expect(view.setLibrary).toHaveBeenCalledWith(library.collection);
    expect(library.collection).not.toBe(before);
    expect(library.collection.courseFolders?.map((folder) => folder.label)).toEqual([
      'MY COURSES',
      'MY NONSTOP',
      'MY DAN',
    ]);
    expect(view.restore).toHaveBeenCalledWith(navigation);
  });

  test('lists the made-course folders after charts load from an archive, with no course file loaded', async () => {
    const { library, folders } = harness();
    const archive = zipSync({ 'pack/a.bms': strToU8('#PLAYER 1\n#TITLE alpha\n#BPM 120\n#00111:01\n') });
    await library.processIncomingFiles([new File([archive], 'pack.zip')]);
    expect(library.collection.charts.map((chart) => chart.title)).toEqual(['alpha']);
    expect(folders()).toEqual(['MY COURSES', 'MY NONSTOP', 'MY DAN']);
  });
});

describe('LibraryService chart hashing for courses', () => {
  const chart = { id: 'a', chartPath: 'a.bms', directoryLabel: '' } as unknown as LibraryChart;

  test('hashes no chart while no course has fixed stages', async () => {
    const resolveChartHashes = vi.fn(async () => undefined);
    const { library } = harness({ resolveChartHashes });
    library.collection = { ...library.collection, charts: [chart] };
    await library.refreshMadeCourses();
    expect(resolveChartHashes).not.toHaveBeenCalled();
  });

  test('hashes every chart once a made course needs to find its stages', async () => {
    const resolveChartHashes = vi.fn(async () => undefined);
    const course = {
      title: 'Mine',
      kind: 'course',
      stages: [],
    } as unknown as LibraryServiceOptions['courseMaker']['courses'][number];
    const { library } = harness({ resolveChartHashes, courseMaker: { courses: [course] } });
    library.collection = { ...library.collection, charts: [chart] };
    await library.refreshMadeCourses();
    expect(resolveChartHashes).toHaveBeenCalledWith(chart);
  });
});

describe('LibraryService kept random courses', () => {
  const drawn: LibraryCourse = {
    id: 'random',
    playable: true,
    stages: [],
    definition: {
      name: 'Random',
      kind: 'expert',
      stages: [],
      constraints: [],
      trophies: [],
      release: true,
      source: { format: 'beatoraja-random' },
    },
  };
  const at = new Date(2026, 9, 24, 12, 34, 56);
  function historyLibrary() {
    const h = harness();
    h.library.collection = {
      sources: [],
      charts: [],
      errors: [],
      categories: { courses: [{ label: 'MY COURSES', charts: [], courses: [drawn] }] },
      courseFolders: [
        { label: 'MY COURSES', charts: [], courses: [drawn] },
        { label: 'MY DAN', charts: [], courses: [drawn] },
      ],
    };
    return h;
  }
  const navigation = (label: string): BrowseSnapshot => ({ folderPath: [label], cursors: [0, 0] });

  test('names a fixed draw in local time, defers listing, and remembers it once after the original bars', () => {
    const { library } = historyLibrary();
    const first = library.prepareDrawnCourse(drawn, navigation('MY COURSES'), at);
    const second = library.prepareDrawnCourse(drawn, navigation('MY COURSES'), at);
    expect(first.course.definition).toMatchObject({ name: 'Random 20261024_123456', release: false });
    expect(first.course.random).toBeUndefined();
    expect(first.course.stages).toBe(drawn.stages);
    expect(first.course.id).not.toBe(second.course.id);
    expect(library.collection.courseFolders![0]!.courses).toEqual([drawn]);
    first.remember();
    first.remember();
    second.remember();
    expect(library.collection.courseFolders![0]!.courses).toEqual([drawn, first.course, second.course]);
    expect(library.collection.categories?.courses?.[0]?.courses).toEqual([drawn, first.course, second.course]);
    expect(library.collection.courseFolders![1]!.courses).toEqual([drawn]);
    expect(drawn.definition.name).toBe('Random');
    expect(drawn.definition.release).toBe(true);
  });

  test('keeps at most 100 across folders, evicting the oldest without touching the original bars', () => {
    const { library } = historyLibrary();
    const kept = Array.from({ length: 101 }, (_, i) => {
      const prepared = library.prepareDrawnCourse(drawn, navigation(i % 2 === 0 ? 'MY COURSES' : 'MY DAN'), at);
      prepared.remember();
      return prepared.course;
    });
    const folders = library.collection.courseFolders!;
    expect(folders.flatMap((folder) => folder.courses!.slice(1))).toHaveLength(100);
    expect(folders[0]!.courses).toEqual([drawn, ...kept.filter((_, i) => i > 0 && i % 2 === 0)]);
    expect(folders[1]!.courses).toEqual([drawn, ...kept.filter((_, i) => i % 2 === 1)]);
  });

  test('preserves imported bars with similar IDs and avoids an existing ID', () => {
    const { library } = historyLibrary();
    const imported = { ...drawn, id: 'be-music:drawn-random:1' };
    library.collection.courseFolders![0]!.courses = [imported];
    const prepared = library.prepareDrawnCourse(drawn, navigation('MY COURSES'), at);
    expect(prepared.course.id).not.toBe(imported.id);
    prepared.remember();
    expect(library.collection.courseFolders![0]!.courses).toEqual([imported, prepared.course]);
  });

  test('survives course-folder rebuilds, but a new session has no history', async () => {
    const { library } = historyLibrary();
    const prepared = library.prepareDrawnCourse(drawn, undefined, at);
    prepared.remember();
    await library.refreshMadeCourses();
    expect(library.collection.courseFolders!.find((folder) => folder.label === 'MY COURSES')!.courses!.at(-1)).toBe(
      prepared.course,
    );
    expect(harness().library.collection.courseFolders).toBeUndefined();
  });
});

describe('the folder reload', () => {
  /** A dropped folder as `webkitGetAsEntry` gives it: its files are read from `files` each time it is walked. */
  function folderEntry(name: string, files: Map<string, string>): FileSystemEntry {
    const fileEntry = (fileName: string) =>
      ({
        isFile: true,
        isDirectory: false,
        name: fileName,
        file: (resolve: (file: File) => void) => resolve(new File([files.get(fileName)!], fileName)),
      }) as unknown as FileSystemEntry;
    return {
      isFile: false,
      isDirectory: true,
      name,
      createReader: () => {
        let read = false;
        return {
          readEntries: (resolve: (entries: FileSystemEntry[]) => void) => {
            resolve(read ? [] : [...files.keys()].map(fileEntry));
            read = true;
          },
        };
      },
    } as unknown as FileSystemEntry;
  }
  const bms = (title: string) => `#PLAYER 1\n#TITLE ${title}\n#BPM 120\n#00111:01\n`;

  test('opens the first charts before completing a large folder and keeps their paths and ids', async () => {
    const { library } = harness();
    const files = Array.from({ length: 130 }, (_, i) => dropped('Pack/Set/' + i + '/chart.bms', bms('track ' + i)));
    const readFiles = vi.fn(async () => files);
    const onLoaded = vi.fn();
    await library.processIncomingFiles(files, { readFiles, onLoaded });
    const first = library.collection.charts;
    expect(first).toHaveLength(32);
    expect(first[0]?.chartPath).toBe('Pack/Set/0/chart.bms');
    expect(onLoaded).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(library.collection.charts).toHaveLength(130);
    expect(library.collection.charts[0]?.id).toBe(first[0]?.id);
    expect(readFiles).not.toHaveBeenCalled();
    await library.refreshCharts();
    expect(readFiles).toHaveBeenCalledTimes(1);
  });

  test('walks a dropped folder again, so charts added on disk since show up', async () => {
    const { library, shown } = harness();
    const files = new Map([['a.bms', bms('alpha')]]);
    const entry = folderEntry('pack', files);
    await library.processIncomingFiles(await readDropEntries([entry]), { entries: [entry] });
    expect(library.collection.charts.map((chart) => chart.title)).toEqual(['alpha']);
    files.set('b.bms', bms('beta'));
    await library.reloadCharts();
    expect(library.collection.charts.map((chart) => chart.title).sort()).toEqual(['alpha', 'beta']);
    expect(shown.length).toBeGreaterThan(1);
  });

  test('reads a changed folder again where the select screen stands, and swaps the library in whole', async () => {
    const navigation = { folderPath: ['pack'] } as unknown as BrowseSnapshot;
    const view = { snapshot: vi.fn(() => navigation), setLibrary: vi.fn(), restore: vi.fn() };
    const { library, shown, statuses } = harness({ selectView: () => view as unknown as SelectScene });
    const files = new Map([['a.bms', bms('alpha')]]);
    const entry = folderEntry('pack', files);
    const onLoaded = vi.fn();
    await library.processIncomingFiles(await readDropEntries([entry]), { entries: [entry], onLoaded });
    expect(onLoaded).toHaveBeenCalledTimes(1);
    const before = library.collection;
    const shows = shown.length;
    files.set('b.bms', bms('beta'));
    const refreshed = library.refreshCharts();
    // Until the charts are read again, the screens go on with the ones they have.
    expect(library.collection).toBe(before);
    await refreshed;
    expect(library.collection.charts.map((chart) => chart.title).sort()).toEqual(['alpha', 'beta']);
    expect(library.collection.charts.map((chart) => chart.id).sort()[0]).toBe(before.charts[0]!.id);
    expect(onLoaded).toHaveBeenCalledTimes(2);
    // The select screen keeps its place instead of being shown again.
    expect(shown.length).toBe(shows);
    expect(view.setLibrary).toHaveBeenCalledWith(library.collection);
    expect(view.restore).toHaveBeenCalledWith(navigation);
    expect(statuses.at(-1)).toBe('2 charts loaded');
  });

  test.each([{ files: [] }, { files: [dropped('Pack/readme.txt', 'notes')] }])(
    'finds new charts when the saved folder listing had no charts (%j)',
    async ({ files }) => {
      const { library } = harness();
      await library.processIncomingFiles(files, {
        startup: true,
        readFiles: async () => [dropped('Pack/new.bms', bms('New chart'))],
      });
      expect(library.collection.charts).toHaveLength(0);

      await library.refreshCharts();
      expect(library.collection.charts.map(({ title }) => title)).toEqual(['New chart']);
    },
  );

  test('leaves a play alone, and reads the changed folder once the select screen shows again', async () => {
    const view = { snapshot: vi.fn(() => ({})), setLibrary: vi.fn(), restore: vi.fn() };
    const { library, showing } = harness({ selectView: () => view as unknown as SelectScene });
    const files = new Map([['a.bms', bms('alpha')]]);
    const entry = folderEntry('pack', files);
    await library.processIncomingFiles(await readDropEntries([entry]), { entries: [entry] });
    files.set('b.bms', bms('beta'));
    showing.current = 'play';
    await library.refreshCharts();
    library.selectShown();
    expect(library.collection.charts).toHaveLength(1);
    expect(view.setLibrary).not.toHaveBeenCalled();
    showing.current = 'select';
    library.selectShown();
    await vi.waitFor(() => expect(library.collection.charts).toHaveLength(2));
    await vi.waitFor(() => expect(view.setLibrary).toHaveBeenCalledWith(library.collection));
    // Read once: the next showing has nothing left to read.
    view.setLibrary.mockClear();
    library.selectShown();
    await Promise.resolve();
    expect(view.setLibrary).not.toHaveBeenCalled();
  });

  test('a load that starts while the charts are read again waits for them, and adds to the new library', async () => {
    const { library } = harness();
    const first = folderEntry('first', new Map([['a.bms', bms('alpha')]]));
    const second = folderEntry('second', new Map([['b.bms', bms('beta')]]));
    await library.processIncomingFiles(await readDropEntries([first]), { entries: [first] });
    const refreshed = library.refreshCharts();
    const loaded = library.processIncomingFiles(await readDropEntries([second]), { entries: [second] });
    await Promise.all([refreshed, loaded]);
    expect(library.collection.charts.map((chart) => chart.title).sort()).toEqual(['alpha', 'beta']);
    await library.reloadCharts();
    expect(library.collection.charts.map((chart) => chart.title).sort()).toEqual(['alpha', 'beta']);
  });

  test('says so when there is nothing to reload', async () => {
    const { library, statuses } = harness();
    await library.reloadCharts();
    expect(statuses).toContain('No folders to reload');
  });
});

test('a slower source listing cannot overwrite a later library refresh', async () => {
  const { library } = harness();
  const chart = (id: string) => ({ id, chartPath: id + '.bms', directoryLabel: id, sourceLabel: id }) as LibraryChart;
  library.collection = { ...library.collection, charts: Array.from({ length: 1025 }, (_, i) => chart('old' + i)) };
  const pending = library.refreshMadeCourses();
  library.collection = { ...library.collection, charts: [chart('new')] };
  await library.refreshMadeCourses();
  const latest = library.collection.categories;
  expect(latest?.sources?.[0]?.folders?.[0]?.label).toBe('new');
  await pending;
  expect(library.collection.categories).toBe(latest);
});

describe('LibraryService external releases', () => {
  /** A release of one chart, published at its own site. */
  function release(n: number): { url: string; pages: Record<string, string> } {
    const chart = `#TITLE Song ${n}\n#ARTIST Artist\n#BPM 120\n#00111:01\n`;
    const bytes = new TextEncoder().encode(chart);
    const id = (k: number) => `018bcfe5-6800-7000-8000-0000000${n}000${k}`;
    const sourcePath = 'song/7key.bms';
    const url = `https://r${n}.example.com/manifest.json`;
    const manifest: BMSReleaseManifestV0 = {
      schemaVersion: '0.0.0',
      issuer: `https://r${n}.example.com`,
      distributionId: id(2),
      trackId: id(3),
      releaseId: id(4),
      revision: 1,
      publishedAt: '2026-12-07T00:00:00Z',
      publisher: { id: id(5), kind: 'artist', name: 'Artist' },
      track: { title: `Song ${n}`, artist: 'Artist', credits: [] },
      rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
      sourceFiles: [
        {
          path: sourcePath,
          role: 'chart',
          sha256: sha256HexOfBytes(bytes),
          size: bytes.length,
          mediaType: 'text/plain',
          url: 'chart',
        },
      ],
      charts: [
        {
          chartId: id(1),
          format: 'bms',
          sourcePath,
          sha256: sha256HexOfBytes(bytes),
          md5: md5HexOfBytes(bytes),
          chartFingerprint: `bmfp0:${'d'.repeat(64)}`,
          encoding: 'shift_jis',
          mode: '7',
          title: `Song ${n}`,
          features: [],
          requiredCapabilities: ['bms'],
          assetRefs: [],
          resolutionComplete: true,
        },
      ],
      profiles: [
        { id: 'native-original', kind: 'original', chartIds: [id(1)], requiredCapabilities: ['bms'], assets: [] },
      ],
    };
    return { url, pages: { [url]: JSON.stringify(manifest), [new URL('chart', url).href]: chart } };
  }

  /** A library of two releases. A play interrupts the read once, as it fetches `at`. */
  function setUp(at?: string, overrides: Partial<LibraryServiceOptions> = {}) {
    const releases = [release(1), release(2)];
    stubStorage({
      'be-music.external-sources': JSON.stringify(releases.map(({ url }) => ({ url, kind: 'manifest' }))),
    });
    const pages: Record<string, string> = Object.assign({}, ...releases.map((each) => each.pages));
    let waiting = at;
    const h = harness(overrides);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === waiting) {
          waiting = undefined;
          const aborted = new Promise<never>((_, reject) =>
            init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error), { once: true }),
          );
          // A play takes the stage, and the select screen comes back after it.
          h.library.pauseBackgroundRefresh();
          h.library.selectShown();
          await aborted;
        }
        const page = pages[url];
        return page === undefined ? new Response('null', { status: 404 }) : new Response(page);
      }),
    );
    const titles = () => h.library.collection.charts.map((chart) => chart.title).sort();
    return { ...h, titles };
  }

  test('a play started while the releases are read loses none of the ones read before it', async () => {
    const { library, titles } = setUp('https://r2.example.com/manifest.json');
    await library.refreshRegistryLibrary();
    expect(titles()).toEqual(['Song 1', 'Song 2']);
    // Each release is loaded once, however often the library is read.
    await library.refreshRegistryLibrary();
    expect(titles()).toEqual(['Song 1', 'Song 2']);
  });

  test('a play started once their charts are in lists them after it, without loading them again', async () => {
    let interrupted = false;
    const stage = { md5: MD5[0]! };
    const made = {
      name: 'Made',
      kind: 'expert' as const,
      stages: [stage],
      constraints: [],
      trophies: [],
      release: false,
      source: { format: 'lr2crs' as const, type: 0, header: '', hash: '' },
    };
    const { library, titles, shown } = setUp(undefined, {
      courseMaker: { courses: [made] },
      resolveChartHashes: async () => {
        if (!interrupted) {
          interrupted = true;
          library.pauseBackgroundRefresh();
          library.selectShown();
        }
        return undefined;
      },
    });
    await library.refreshRegistryLibrary();
    expect(interrupted).toBe(true);
    expect(titles()).toEqual(['Song 1', 'Song 2']);
    expect(library.collection.courseFolders).toBeDefined();
    expect(shown.at(-1)).toBe(library.collection);
  });
});
