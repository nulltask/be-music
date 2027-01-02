import { type BeMusicCourseReplay, type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  CourseReplayLink,
  fetchCourseRunReplay,
  fetchScoreReplay,
  findRegistryChartRelease,
  parseCourseReplayLink,
  parseReplayLink,
  ReplayLink,
  withoutReplayLink,
  type CourseReplayLinkDeps,
  type ReplayLinkDeps,
} from './replay-link.ts';

const REGISTRY = 'https://registry.be-music.app';
const ID = '0190f3a4-5b6c-7d8e-9f01-23456789abcd';
const replay = {
  chart: { title: 'Song', sha256: 'aa' },
  play: {
    autoScratch: { p1: false, p2: false },
    gauge: { p1: 'GROOVE' },
    mode: 'manual',
    rules: createReplayRules('lr2'),
    end: { reason: 'complete' },
  },
} as unknown as BeMusicReplay;
const chart = { id: 'a', title: 'Song' } as LibraryChart;

describe('replay link URLs', () => {
  test('reads a score ID, and nothing that is not one', () => {
    expect(parseReplayLink(`https://play.be-music.app/?replay=${ID}`)).toBe(ID);
    expect(parseReplayLink('https://play.be-music.app/')).toBeUndefined();
    expect(parseReplayLink('https://play.be-music.app/?replay=')).toBeUndefined();
    expect(parseReplayLink('https://play.be-music.app/?replay=https://evil.example/a.json')).toBeUndefined();
    expect(parseReplayLink('https://play.be-music.app/?replay=../me')).toBeUndefined();
  });

  test('reads a course run ID; a score in the same link wins', () => {
    expect(parseCourseReplayLink(`https://play.be-music.app/?course-replay=${ID}`)).toBe(ID);
    expect(parseReplayLink(`https://play.be-music.app/?course-replay=${ID}`)).toBeUndefined();
    expect(parseCourseReplayLink('https://play.be-music.app/?course-replay=https://evil.example/a')).toBeUndefined();
    const both = `https://play.be-music.app/?course-replay=run&replay=${ID}`;
    expect(parseReplayLink(both)).toBe(ID);
    expect(parseCourseReplayLink(both)).toBeUndefined();
    expect(parseCourseReplayLink('https://play.be-music.app/?course-replay=run&replay=../me')).toBe('run');
    expect(withoutReplayLink(both)).toBe('/');
  });

  test('takes only the replay out of the address', () => {
    expect(withoutReplayLink(`https://play.be-music.app/?renderer=webgl&replay=${ID}#x`)).toBe('/?renderer=webgl#x');
    expect(withoutReplayLink(`https://play.be-music.app/?replay=${ID}`)).toBe('/');
  });
});

describe('fetchScoreReplay', () => {
  test.each([
    [404, 'not-found'],
    [500, 'unavailable'],
  ])('HTTP %i is %s', async (status, failure) => {
    const doFetch = vi.fn(async () => new Response('{}', { status }));
    expect(await fetchScoreReplay(ID, doFetch)).toEqual({ failure });
    expect(doFetch).toHaveBeenCalledWith(expect.stringContaining(`/api/v0/scores/${ID}/replay`), {
      credentials: 'same-origin',
    });
  });

  test('tells a failed request from a replay this player cannot read', async () => {
    const offline = async () => Promise.reject(new TypeError('offline'));
    expect(await fetchScoreReplay(ID, offline)).toEqual({ failure: 'unavailable' });
    expect(await fetchScoreReplay(ID, async () => new Response('{"no":"replay"}'))).toEqual({ failure: 'unreadable' });
  });
});

test('a course run replay is read from its own route, with the same failures', async () => {
  const doFetch = vi.fn(async () => new Response('{}', { status: 404 }));
  expect(await fetchCourseRunReplay(ID, doFetch)).toEqual({ failure: 'not-found' });
  expect(doFetch).toHaveBeenCalledWith(expect.stringContaining(`/api/v0/course-scores/${ID}/replay`), {
    credentials: 'same-origin',
  });
  expect(await fetchCourseRunReplay(ID, async () => new Response('', { status: 503 }))).toEqual({
    failure: 'unavailable',
  });
  expect(await fetchCourseRunReplay(ID, async () => new Response('{"no":"replay"}'))).toEqual({
    failure: 'unreadable',
  });
});

describe('findRegistryChartRelease', () => {
  const item = (sha256: string, manifestURL: string) => ({ sha256, release: { manifestURL } });

  test('asks by SHA-256 first and takes the newest release', async () => {
    const doFetch = vi.fn(async (_url: string | URL | Request) =>
      Response.json({ items: [item('AA', `${REGISTRY}/new`), item('aa', `${REGISTRY}/old`)] }),
    );
    expect(await findRegistryChartRelease({ sha256: 'AA', chartFingerprint: 'bmfp0:x' }, REGISTRY, doFetch)).toEqual({
      manifestURL: `${REGISTRY}/new`,
      sha256: 'aa',
    });
    expect(doFetch.mock.calls.map(([url]) => url)).toEqual([`${REGISTRY}/v0/charts/resolve?sha256=aa`]);
  });

  test('falls back to the fingerprint, with the hash of the file found', async () => {
    const doFetch = async (url: string | URL | Request) =>
      Response.json({ items: (url as string).includes('fingerprint=') ? [item('bb', `${REGISTRY}/m`)] : [] });
    expect(await findRegistryChartRelease({ sha256: 'aa', chartFingerprint: 'bmfp0:x' }, REGISTRY, doFetch)).toEqual({
      manifestURL: `${REGISTRY}/m`,
      sha256: 'bb',
    });
  });

  test('asks by MD5 after SHA-256, for a chart a difficulty table names by MD5 alone', async () => {
    const doFetch = vi.fn(async (url: string | URL | Request) =>
      Response.json({ items: (url as string).includes('md5=') ? [item('cc', `${REGISTRY}/t`)] : [] }),
    );
    expect(await findRegistryChartRelease({ md5: 'AB'.repeat(16) }, REGISTRY, doFetch)).toEqual({
      manifestURL: `${REGISTRY}/t`,
      sha256: 'cc',
    });
    expect(doFetch.mock.calls.map(([url]) => url)).toEqual([`${REGISTRY}/v0/charts/resolve?md5=${'ab'.repeat(16)}`]);
  });

  test('is undefined when the Registry does not answer or the replay identifies no chart', async () => {
    const offline = vi.fn(async () => Promise.reject(new TypeError('offline')));
    expect(await findRegistryChartRelease({ sha256: 'aa' }, REGISTRY, offline)).toBeUndefined();
    offline.mockClear();
    expect(await findRegistryChartRelease({}, REGISTRY, offline)).toBeUndefined();
    expect(offline).not.toHaveBeenCalled();
  });
});

describe('ReplayLink', () => {
  function harness(changes: Partial<ReplayLinkDeps> = {}) {
    const deps = {
      fetchReplay: vi.fn<ReplayLinkDeps['fetchReplay']>(async () => ({ replay })),
      findChart: vi.fn<ReplayLinkDeps['findChart']>(async () => undefined),
      findRelease: vi.fn<ReplayLinkDeps['findRelease']>(async () => undefined),
      loadRelease: vi.fn<ReplayLinkDeps['loadRelease']>(async () => {}),
      onChange: vi.fn<ReplayLinkDeps['onChange']>(),
      ...changes,
    };
    return { link: new ReplayLink(deps), deps };
  }

  test('a chart in the library is ready without asking the Registry', async () => {
    const { link, deps } = harness({ findChart: async () => chart });
    await link.load();
    expect(link.state).toEqual({ kind: 'ready', replay, chart });
    expect(deps.findRelease).not.toHaveBeenCalled();
  });

  test('a chart on the Registry is loaded and found by the hash of its file', async () => {
    const findChart = vi.fn(async (_replay: BeMusicReplay, sha256?: string) => (sha256 === 'bb' ? chart : undefined));
    const { link, deps } = harness({ findChart, findRelease: async () => ({ manifestURL: 'm', sha256: 'bb' }) });
    await link.load();
    expect(deps.loadRelease).toHaveBeenCalledWith('m');
    expect(link.state.kind).toBe('ready');
  });

  test('a missing chart waits, and is ready once the library has it', async () => {
    const findChart = vi.fn<ReplayLinkDeps['findChart']>(async () => undefined);
    const { link, deps } = harness({ findChart });
    await link.recheck();
    expect(findChart).not.toHaveBeenCalled();
    await link.load();
    expect(link.state).toEqual({ kind: 'missing', replay });
    await link.recheck();
    expect(deps.onChange).toHaveBeenCalledTimes(1);
    findChart.mockResolvedValue(chart);
    await link.recheck();
    expect(deps.onChange).toHaveBeenLastCalledWith({ kind: 'ready', replay, chart });
  });

  test('a replay that cannot be fetched fails', async () => {
    const { link, deps } = harness({ fetchReplay: async () => ({ failure: 'not-found' }) });
    await link.load();
    expect(link.state).toEqual({ kind: 'failed', failure: 'not-found' });
    expect(deps.findChart).not.toHaveBeenCalled();
  });
});

describe('CourseReplayLink', () => {
  const stage = (sha256: string) => ({ played: false, sha256 });
  const course = (...hashes: string[]) =>
    ({ course: { name: 'Dan', kind: 'grade' }, stages: hashes.map(stage) }) as unknown as BeMusicCourseReplay;
  const chartOf = (sha256: string) => ({ id: sha256, title: sha256 }) as LibraryChart;

  /** A link over a library that holds the charts of `owned`; a loaded release adds the charts `releases` gives it. */
  function harness(log: BeMusicCourseReplay, owned: string[], releases: Record<string, string> = {}) {
    const library = new Set(owned);
    const hashes = log.stages!.map((entry) => (entry as { sha256: string }).sha256);
    const deps = {
      fetchReplay: vi.fn<CourseReplayLinkDeps['fetchReplay']>(async () => ({ replay: log })),
      findStageCharts: vi.fn<CourseReplayLinkDeps['findStageCharts']>(async (_log, released) =>
        hashes.map((hash, index) => {
          const held = [hash, released.get(index)].find((key) => key !== undefined && library.has(key));
          return held === undefined ? undefined : chartOf(held);
        }),
      ),
      findRelease: vi.fn<CourseReplayLinkDeps['findRelease']>(async ({ sha256 }) => {
        const manifestURL = releases[sha256!];
        return manifestURL === undefined ? undefined : { manifestURL, sha256: `${sha256}-released` };
      }),
      loadRelease: vi.fn<CourseReplayLinkDeps['loadRelease']>(async (manifestURL) => {
        for (const [hash, url] of Object.entries(releases)) if (url === manifestURL) library.add(`${hash}-released`);
      }),
      onChange: vi.fn<CourseReplayLinkDeps['onChange']>(),
    };
    return { link: new CourseReplayLink(deps), deps, library };
  }

  test('is ready without asking the Registry when every stage is in the library, one chart twice', async () => {
    const log = course('a', 'b', 'a');
    const { link, deps } = harness(log, ['a', 'b']);
    await link.load();
    expect(link.state).toEqual({ kind: 'ready', replay: log, charts: [chartOf('a'), chartOf('b'), chartOf('a')] });
    expect(deps.findRelease).not.toHaveBeenCalled();
  });

  test('loads each release of the missing stages once, one after another, and counts them', async () => {
    const log = course('a', 'b', 'c', 'b');
    const { link, deps } = harness(log, ['a'], { b: 'm1', c: 'm2' });
    await link.load();
    expect(deps.loadRelease.mock.calls).toEqual([['m1'], ['m2']]);
    expect(deps.onChange.mock.calls.map(([state]) => state)).toEqual([
      { kind: 'loading', progress: { loaded: 0, total: 2 } },
      { kind: 'loading', progress: { loaded: 1, total: 2 } },
      expect.objectContaining({ kind: 'ready' }),
    ]);
  });

  test('names the stages found nowhere, and is ready once the library has them all', async () => {
    const log = course('a', 'b', 'c');
    const { link, deps, library } = harness(log, [], { a: 'm1' });
    await link.load();
    expect(link.state).toMatchObject({ kind: 'missing', stages: [{ index: 1 }, { index: 2 }] });
    deps.onChange.mockClear();
    await link.recheck();
    expect(deps.onChange).not.toHaveBeenCalled();
    library.add('b');
    await link.recheck();
    expect(link.state).toMatchObject({ kind: 'missing', stages: [{ index: 2 }] });
    library.add('c');
    await link.recheck();
    expect(link.state.kind).toBe('ready');
  });

  test('a NONSTOP run asks for its stages too', async () => {
    const log = {
      course: { name: 'Mix', kind: 'nonstop' },
      nonstop: {
        replay: { ...replay, chart: { ...replay.chart, notes: [] }, inputs: [] },
        stages: ['a', 'b'].map((sha256) => ({ chart: { title: sha256.toUpperCase(), sha256 } })),
      },
    } as unknown as BeMusicCourseReplay;
    const { deps } = harness(course('a', 'b'), ['a']);
    const link = new CourseReplayLink({ ...deps, fetchReplay: async () => ({ replay: log }) });
    await link.load();
    expect(link.state).toMatchObject({ kind: 'missing', stages: [{ index: 1, title: 'B' }] });
  });

  test('a link turned down loads no further release', async () => {
    const { link, deps } = harness(course('a', 'b'), [], { a: 'm1', b: 'm2' });
    deps.loadRelease.mockImplementationOnce(async () => link.cancel());
    await link.load();
    expect(deps.loadRelease).toHaveBeenCalledTimes(1);
    expect(link.state.kind).toBe('loading');
  });
});
