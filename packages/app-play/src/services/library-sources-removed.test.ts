import type { SceneKind } from '@be-music/player-browser/host';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { BEMUSE_SERVER_URLS_STORAGE_KEY } from '../bemuse-server.ts';
import { COURSE_TABLE_URLS_STORAGE_KEY, courseTableList } from '../course-table-import.ts';
import { LibraryService } from './library.ts';
import type { LibraryServiceOptions } from './library-options.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';

vi.mock('../loading-overlay.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../loading-overlay.ts')>()),
  applyLoadProgress: () => {},
  showLoadingOverlay: () => {},
  hideLoadingOverlay: () => {},
}));

const TABLE_HEADER = 'https://table.example/insane/header.json';
const HEADER = JSON.stringify({ name: 'Insane', course: [[{ name: 'Dan 1', md5: ['a'.repeat(32)] }]] });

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

function stubStorage(entries: Record<string, string>): Map<string, string> {
  const values = new Map(Object.entries(entries));
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
  vi.stubGlobal('window', { localStorage });
  return values;
}

function harness() {
  const showing: { current: SceneKind | undefined } = { current: 'select' };
  const options: LibraryServiceOptions = {
    elements: {
      shell: fakeElement(),
      loadingOverlay: fakeElement(),
      loadingLabel: fakeElement(),
      loadingBarFill: fakeElement(),
      loadingCounter: fakeElement(),
    },
    resolveChartHashes: async () => undefined,
    courseMaker: { courses: [] },
    scoreboardCaches: new ScoreboardCaches(),
    showDiscovery: () => {},
    selectView: () => undefined,
    showing: () => showing.current,
    setStatus: () => {},
    showSelect: vi.fn(async () => {}),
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
  };
  const library = new LibraryService(options);
  const folders = (): string[] =>
    (library.collection.courseFolders ?? []).flatMap((folder) =>
      folder.label === 'Be-Music Registry'
        ? (folder.folders ?? []).flatMap((group) => group.folders ?? [group]).map(({ label }) => label)
        : [folder.label],
    );
  return { library, folders, options, showing };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('a difficulty table removed while its import is in flight is not listed', async () => {
  stubStorage({
    [COURSE_TABLE_URLS_STORAGE_KEY]: JSON.stringify([TABLE_HEADER]),
    [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]',
  });
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  let asked!: () => void;
  const requested = new Promise<void>((resolve) => (asked = resolve));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!url.includes('table.example')) throw new TypeError('Failed to fetch');
      asked();
      await answered;
      return new Response(HEADER);
    }),
  );
  const { library, folders } = harness();
  const importing = library.importCourseTables([TABLE_HEADER], false);
  await requested;
  // What the Remove button does (`ui/options/course-tables.ts`, `remove`).
  expect(courseTableList.change(() => [])).toEqual([]);
  await library.removeCourseTable(TABLE_HEADER);
  answer();
  await importing;
  expect(library.courseTableLabel(TABLE_HEADER)).toBeUndefined();
  expect(folders()).not.toContain('Insane');
});

test('a listed table removed during a reload of the folders stays removed', async () => {
  stubStorage({
    [COURSE_TABLE_URLS_STORAGE_KEY]: JSON.stringify([TABLE_HEADER]),
    [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]',
  });
  let gate: Promise<void> = Promise.resolve();
  let asked: () => void = () => {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!url.includes('table.example')) throw new TypeError('Failed to fetch');
      asked();
      await gate;
      return new Response(HEADER);
    }),
  );
  const { library, folders } = harness();
  await library.importCourseTables([TABLE_HEADER], false);
  expect(folders()).toContain('Insane');
  let answer!: () => void;
  gate = new Promise<void>((resolve) => (answer = resolve));
  const requested = new Promise<void>((resolve) => (asked = resolve));
  const reloading = library.reloadCharts();
  await requested;
  courseTableList.change(() => []);
  await library.removeCourseTable(TABLE_HEADER);
  expect(folders()).not.toContain('Insane');
  answer();
  await reloading;
  expect(folders()).not.toContain('Insane');
});

test('adding a Bemuse server from the Options dialog leaves a running play up', async () => {
  const index = 'https://server.example.org/index.json';
  stubStorage({ [COURSE_TABLE_URLS_STORAGE_KEY]: '[]', [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ songs: [] }), { headers: { 'content-type': 'application/json' } })),
  );
  const { library, options, showing } = harness();
  showing.current = 'play';
  options.elements.shell.classList.add('playing');
  await library.loadBemuseServers([index]);
  // As a difficulty table added during a play does (`importCourseTables`, "leaves a play, decide or result screen up").
  expect(options.showSelect).not.toHaveBeenCalled();
});

test('a Bemuse server added while the play holds the library still is read once the select screen is back', async () => {
  const index = 'https://server.example.org/index.json';
  stubStorage({ [COURSE_TABLE_URLS_STORAGE_KEY]: '[]', [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]' });
  const fetched = vi.fn(
    async (_url: string) =>
      new Response(JSON.stringify({ songs: [] }), { headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetched);
  const { library, options, showing } = harness();
  showing.current = 'play';
  options.elements.shell.classList.add('playing');
  library.pauseBackgroundRefresh();
  const loading = library.loadBemuseServers([index]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fetched).not.toHaveBeenCalled();
  options.elements.shell.classList.remove('playing');
  showing.current = 'select';
  library.selectShown();
  await loading;
  expect(fetched).toHaveBeenCalled();
});

test('Bemuse servers are read at once and listed in the order given, a failed one left out', async () => {
  stubStorage({ [COURSE_TABLE_URLS_STORAGE_KEY]: '[]', [BEMUSE_SERVER_URLS_STORAGE_KEY]: '[]' });
  const urlOf = (name: string) => `https://${name}.example.org/index.json`;
  const answers = new Map<string, () => void>();
  const fetched = vi.fn(async (url: string) => {
    if (url.endsWith('.bms')) return new Response(`#TITLE ${new URL(url).host}\n#00111:01\n`);
    if (!url.endsWith('/index.json')) return new Response('missing', { status: 404 });
    await new Promise<void>((resolve) => answers.set(url, resolve));
    if (url === urlOf('down')) throw new TypeError('Failed to fetch');
    return Response.json({ songs: [{ path: 'song', bemusepack_url: null, charts: [{ file: 'a.bms' }] }] });
  });
  vi.stubGlobal('fetch', fetched);
  const { library } = harness();
  const urls = ['first', 'down', 'second'].map(urlOf);
  const loading = library.loadBemuseServers([...urls, urls[0]!]);
  // Every index is asked for before any has answered, a repeated one once.
  await vi.waitFor(() => expect([...answers.keys()]).toEqual(urls));
  for (const url of [...urls].reverse()) {
    answers.get(url)!();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await loading;
  expect(library.collection.charts.map(({ chart }) => chart.metadata.title)).toEqual([
    'first.example.org',
    'second.example.org',
  ]);
  expect(fetched.mock.calls.filter(([url]) => url === urls[0])).toHaveLength(1);
});
