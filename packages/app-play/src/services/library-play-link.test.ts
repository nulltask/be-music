import { md5HexOfBytes, type BrowserChartCollection } from '@be-music/player-browser/collection';
import type { SceneKind } from '@be-music/player-browser/host';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { hideLoadingOverlay, offerLoadingCancel, showLoadingOverlay } from '../loading-overlay.ts';
import type { PlayLink } from '../play-link.ts';
import type { LibraryServiceOptions } from './library-options.ts';
import { LibraryService } from './library.ts';
import { LIBRARY_WAIT_MS } from './registry-load.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';

vi.mock('../loading-overlay.ts', () => ({
  applyLoadProgress: vi.fn(),
  hideLoadingOverlay: vi.fn(),
  offerLoadingCancel: vi.fn(),
  showLoadingOverlay: vi.fn(),
}));

const ISSUER = 'https://registry.be-music.app';
const id = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const RELEASE_URL = `${ISSUER}/v0/releases/${id(1)}/manifest`;
const COURSE_URL = `${ISSUER}/v0/courses/${id(2)}`;
const FILES = ['First', 'Second'].map((title) => `#TITLE ${title}\n#ARTIST Artist\n#BPM 120\n#00111:01\n`);
const CHARTS = FILES.map((text, index) => {
  const bytes = new TextEncoder().encode(text);
  return { chartId: id(10 + index), path: `${index}.bms`, url: `${ISSUER}/files/${index}`, bytes };
});
const [FIRST, SECOND] = CHARTS as [(typeof CHARTS)[number], (typeof CHARTS)[number]];
const SOUND = { sha256: 'e'.repeat(64), size: 4, mediaType: 'audio/wav', url: '/files/kick' };

const MANIFEST: BMSReleaseManifestV0 = {
  schemaVersion: '0.0.0',
  issuer: ISSUER,
  distributionId: id(3),
  trackId: id(4),
  releaseId: id(1),
  revision: 1,
  publishedAt: '2026-12-07T00:00:00Z',
  publisher: { id: id(5), kind: 'artist', name: 'Artist' },
  track: { title: 'Track', artist: 'Artist', credits: [] },
  rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
  sourceFiles: [
    ...CHARTS.map(({ path, url, bytes }) => ({
      path,
      role: 'chart' as const,
      sha256: sha256HexOfBytes(bytes),
      size: bytes.length,
      mediaType: 'text/plain',
      url,
    })),
    { path: 'kick.wav', role: 'audio', ...SOUND },
  ],
  charts: CHARTS.map(({ chartId, path, bytes }) => ({
    chartId,
    format: 'bms',
    sourcePath: path,
    sha256: sha256HexOfBytes(bytes),
    md5: md5HexOfBytes(bytes),
    chartFingerprint: `bmfp0:${'d'.repeat(64)}`,
    encoding: 'shift_jis',
    mode: '7',
    title: path,
    features: [],
    requiredCapabilities: ['bms'],
    assetRefs: ['kick.wav'],
    resolutionComplete: true,
  })),
  profiles: [
    {
      id: 'native-original',
      kind: 'original',
      chartIds: CHARTS.map(({ chartId }) => chartId),
      requiredCapabilities: ['bms'],
      assets: [{ sourcePath: 'kick.wav', blob: SOUND }],
    },
  ],
};

const COURSE = {
  id: id(2),
  name: 'Linked Course',
  currentRevision: {
    revision: 1,
    courseFingerprint: 'f'.repeat(64),
    definition: { name: 'Linked Course', kind: 'grade', stages: [{ md5: 'a'.repeat(32) }], constraints: [] },
  },
};

const releaseLink = (chartId?: string): PlayLink => ({
  manifestURL: RELEASE_URL,
  ...(chartId === undefined ? {} : { chartId }),
});

const NEVER = Symbol('never');

/** What the Registry answers, by URL: a text, an HTTP status, or an answer that never comes. Anything else is a 404. */
let answers: Record<string, string | number | typeof NEVER>;

beforeEach(() => {
  vi.clearAllMocks();
  for (const level of ['warn', 'info', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  answers = {
    [RELEASE_URL]: JSON.stringify(MANIFEST),
    [COURSE_URL]: JSON.stringify(COURSE),
    ...Object.fromEntries(CHARTS.map(({ url }, index) => [url, FILES[index]!])),
  };
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('window', { localStorage: { getItem: () => '[]', setItem: () => {} } });
  vi.stubGlobal('fetch', async (url: string) => {
    const answer = answers[new URL(url).pathname === '/api/v0/library/subscriptions' ? 'subscriptions' : url] ?? 404;
    if (answer === NEVER) return new Promise<Response>(() => {});
    return typeof answer === 'number' ? new Response('null', { status: answer }) : new Response(answer);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function element(): HTMLDivElement {
  return {
    classList: { add: () => {}, remove: () => {}, contains: () => false, toggle: () => false },
    style: {},
  } as unknown as HTMLDivElement;
}

/** A library whose select screen records the collection it was last shown with. */
function harness(overrides: Partial<LibraryServiceOptions> = {}) {
  const shown: BrowserChartCollection[] = [];
  const browseTo = vi.fn<LibraryServiceOptions['browseTo']>();
  const library: LibraryService = new LibraryService({
    elements: {
      shell: element(),
      loadingOverlay: element(),
      loadingLabel: element(),
      loadingBarFill: element(),
      loadingCounter: element(),
    },
    resolveChartHashes: async () => undefined,
    courseMaker: { courses: [] },
    scoreboardCaches: new ScoreboardCaches(),
    selectView: () => undefined,
    showing: (): SceneKind => 'select',
    setStatus: () => {},
    showSelect: async () => {
      shown.push(library.collection);
    },
    leaveSelect: async () => false,
    browseTo,
    startReplayReplayFromFile: async () => {},
    loadTheme: async () => {},
    loadBeatorajaTheme: async () => {},
    playSkins: () => ({}),
    selectSkin: () => undefined,
    resultSkin: () => undefined,
    beatorajaTheme: () => undefined,
    confirmSkinDrop: async () => undefined,
    applyDroppedSkin: () => {},
    skinFamily: () => 'default',
    restoreSkin: vi.fn(),
    ...overrides,
  });
  const opened = () => {
    const key = browseTo.mock.lastCall?.[0].focusKey;
    return library.collection.charts.find((chart) => key?.includes(chart.id))?.title;
  };
  return { library, shown, browseTo, opened };
}

describe('a release’s play link', () => {
  test('opens on the chart it names, else on the first', async () => {
    const named = harness();
    expect(await named.library.openPlayLink(releaseLink(SECOND.chartId))).toBeUndefined();
    expect(named.opened()).toBe('Second');
    const unnamed = harness();
    expect(await unnamed.library.openPlayLink(releaseLink())).toBeUndefined();
    expect(unnamed.opened()).toBe('First');
  });

  test('lists every chart of the release in Recent, the one it opens on first', async () => {
    const { library, shown } = harness();
    await library.openPlayLink(releaseLink(SECOND.chartId));
    expect(shown.at(-1)!.categories!.recentPlays!.map(({ title }) => title)).toEqual(['Second', 'First']);
  });

  test.each([undefined, FIRST.chartId])(
    'says the server failed when the file of the chart it opens on does (chart %s)',
    async (chartId) => {
      answers[FIRST.url] = 503;
      const { library, browseTo } = harness();
      expect(await library.openPlayLink(releaseLink(chartId))).toMatchObject({ kind: 'server' });
      expect(browseTo).not.toHaveBeenCalled();
      expect(library.collection.charts).toEqual([]);
      // Trying again reads it anew.
      answers[FIRST.url] = FILES[0]!;
      expect(await library.openPlayLink(releaseLink(chartId))).toBeUndefined();
    },
  );

  test('says so when the release does not deliver the chart, and loads nothing', async () => {
    const { library } = harness();
    expect(await library.openPlayLink(releaseLink(id(99)))).toMatchObject({ kind: 'not-found' });
    expect(library.collection.charts).toEqual([]);
  });

  test('says so when none of its charts can be read as one', async () => {
    const empty = new TextEncoder().encode('');
    const manifest = structuredClone(MANIFEST);
    for (const chart of manifest.charts) {
      chart.format = 'bmson';
      chart.sourcePath = chart.sourcePath.replace('.bms', '.bmson');
      chart.sha256 = sha256HexOfBytes(empty);
      chart.md5 = md5HexOfBytes(empty);
    }
    for (const file of manifest.sourceFiles.slice(0, 2)) {
      Object.assign(file, { path: file.path.replace('.bms', '.bmson'), sha256: sha256HexOfBytes(empty), size: 0 });
    }
    Object.assign(answers, { [RELEASE_URL]: JSON.stringify(manifest), [FIRST.url]: '', [SECOND.url]: '' });
    expect(await harness().library.openPlayLink(releaseLink())).toEqual({ kind: 'unsupported' });
    expect(await harness().library.openPlayLink(releaseLink(FIRST.chartId))).toEqual({ kind: 'invalid' });
  });
});

describe('a play link while the library is listed again', () => {
  /** A library where another listing starts during the `nth` one, the link's own, and is not over until `finish`. */
  function overtaken(nth: number) {
    let finish = (): void => {};
    const gate = new Promise<void>((resolve) => (finish = resolve));
    let hashed = 0;
    const h = harness({
      // A course of the player's own has the charts hashed as the folders are listed.
      courseMaker: {
        courses: [
          {
            name: 'Made',
            kind: 'expert',
            stages: [{ md5: 'b'.repeat(32) }],
            constraints: [],
            trophies: [],
            release: false,
            source: { format: 'lr2crs', type: 0, header: '', hash: '' },
          },
        ],
      },
      resolveChartHashes: async () => {
        hashed += 1;
        if (hashed === nth) void h.library.refreshMadeCourses();
        else if (hashed === nth + 1) await gate;
        return undefined;
      },
    });
    return { ...h, finish, hashed: () => hashed };
  }

  test('opens a release once its charts are listed', async () => {
    answers[SECOND.url] = 404;
    const { library, shown, finish, hashed } = overtaken(1);
    expect(await library.openPlayLink(releaseLink(FIRST.chartId))).toBeUndefined();
    expect(hashed()).toBe(3);
    expect(shown.at(-1)!.categories?.recentChartIds).toHaveLength(1);
    finish();
  });

  test('opens a Course once it is listed', async () => {
    const { library, shown, browseTo, finish, hashed } = overtaken(2); // Noting the Course as recent lists the folders first.
    const chart = { id: 'x', chartPath: 'p/x.bms', directoryLabel: 'p', sourceLabel: 'p', title: 'x' };
    library.collection = { ...library.collection, charts: [chart as LibraryChart] };
    expect(await library.openPlayLink({ issuer: ISSUER, courseId: id(2) })).toBeUndefined();
    expect(hashed()).toBe(4);
    const [course] = shown.at(-1)!.categories!.recentCourses!;
    expect(course!.definition.name).toBe('Linked Course');
    expect(browseTo.mock.lastCall![0].focusKey).toBe(`course:${course!.id}`);
    finish();
  });
});

describe('the play link the page starts with', () => {
  function start(
    link: PlayLink,
    overrides: Partial<LibraryServiceOptions> = {},
    before?: (library: LibraryService) => void,
  ) {
    const h = harness(overrides);
    before?.(h.library);
    const read = vi.fn();
    void h.library.autoLoad('https://play.be-music.app/', Promise.resolve(), { link, read }).catch(() => {});
    return { ...h, read };
  }

  test('shows that it loads while the library is read, and can be cancelled then', async () => {
    answers.subscriptions = NEVER;
    const { read, browseTo } = start(releaseLink(SECOND.chartId));
    await vi.waitFor(() => expect(showLoadingOverlay).toHaveBeenCalledOnce());
    expect(read).not.toHaveBeenCalled();
    vi.mocked(offerLoadingCancel).mock.lastCall![1]!();
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(hideLoadingOverlay).toHaveBeenCalled();
    expect(browseTo).not.toHaveBeenCalled();
  });

  test('opens without a library that does not answer', async () => {
    vi.useFakeTimers();
    answers.subscriptions = NEVER;
    const { read, opened } = start(releaseLink(SECOND.chartId));
    await vi.advanceTimersByTimeAsync(LIBRARY_WAIT_MS - 1);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(opened()).toBe('Second');
  });

  test('waits for the skin in use, unless it is the built-in one', async () => {
    let loaded!: () => void;
    const skin = new Promise<void>((resolve) => (loaded = resolve));
    const track = (library: LibraryService) => void library.startupSkins.track(skin);
    const builtIn = start(releaseLink(SECOND.chartId), {}, track);
    await vi.waitFor(() => expect(builtIn.read).toHaveBeenCalled());
    const { read, opened } = start(releaseLink(SECOND.chartId), { skinFamily: () => 'lr2' }, track);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(opened()).toBeUndefined();
    loaded();
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(opened()).toBe('Second');
  });

  test('opens without a skin that does not load', async () => {
    vi.useFakeTimers();
    const track = (library: LibraryService) => void library.startupSkins.track(new Promise(() => {}));
    const { read, opened } = start(releaseLink(SECOND.chartId), { skinFamily: () => 'beatoraja' }, track);
    await vi.advanceTimersByTimeAsync(LIBRARY_WAIT_MS - 1);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(opened()).toBe('Second');
  });

  test('shows the select screen left to it when it is cancelled or fails', async () => {
    const pending = { skinFamily: () => 'lr2' as const, showing: () => undefined };
    const never = (library: LibraryService) => void library.startupSkins.track(new Promise(() => {}));
    const cancelled = start(releaseLink(SECOND.chartId), pending, never);
    await vi.waitFor(() => expect(offerLoadingCancel).toHaveBeenCalled());
    vi.mocked(offerLoadingCancel).mock.lastCall![1]!();
    await vi.waitFor(() => expect(cancelled.read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(cancelled.shown).toHaveLength(1);
    const failed = start(releaseLink(id(99)), pending);
    await vi.waitFor(() => expect(failed.read).toHaveBeenCalledOnce());
    expect(failed.read.mock.lastCall![0]).toMatchObject({ kind: 'not-found' });
    expect(failed.shown).toHaveLength(1);
  });

  test('opens when the library could not be read', async () => {
    vi.spyOn(LibraryService.prototype, 'refreshRegistryLibrary').mockRejectedValue(new Error('unreadable'));
    const { read, opened } = start(releaseLink(SECOND.chartId));
    await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(opened()).toBe('Second');
  });
});
