import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  fetchScoreReplay,
  findRegistryChartRelease,
  parseReplayLink,
  ReplayLink,
  withoutReplayLink,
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
