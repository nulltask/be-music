import { describe, expect, it, test } from 'vite-plus/test';
import type { LibraryChart } from '@be-music/player-scene-model';
import { isSameTrack, resolveSceneChartFacts } from './chart-facts.ts';
import type { BrowserAssetSource, BrowserChartCollection } from './types.ts';

const chart = (chartPath: string, sourceId = 's'): LibraryChart =>
  ({ id: `${sourceId}:${chartPath}`, sourceId, chartPath }) as LibraryChart;

const library = (charts: LibraryChart[], files: readonly string[] = []): BrowserChartCollection => ({
  sources: [
    { id: 's', kind: 'directory', label: 's', files: new Map(files.map((path) => [path, new Uint8Array()])) },
  ] as unknown as BrowserAssetSource[],
  charts,
  errors: [],
});

test('charts of one track share their source and directory', () => {
  const [a, b, c, d] = [chart('song/n.bms'), chart('song/h.bms'), chart('other/n.bms'), chart('song/n.bms', 't')];
  expect(isSameTrack(a!, b!)).toBe(true);
  expect(isSameTrack(a!, c!)).toBe(false);
  expect(isSameTrack(a!, d!)).toBe(false);
  expect(isSameTrack(chart('pack\\song/n.bms'), chart('pack/song/h.bms'))).toBe(true);
});

describe('resolveSceneChartFacts', () => {
  it('lists the folder of the chart with the lamps on it', () => {
    const [normal, hyper, other] = [chart('song/n.bms'), chart('song/h.bms'), chart('other/n.bms')];
    const record = { lamp: 'HARD', exScore: 100 } as const;
    const facts = resolveSceneChartFacts(library([normal!, other!, hyper!]), normal!, {
      recordOf: (each) => (each === hyper ? record : undefined),
    });
    expect(facts.siblings).toEqual([{ chart: normal }, { chart: hyper, lamp: 'HARD' }]);
    expect(facts.record).toBeUndefined();
    expect(facts.replayExists).toBe(false);
    expect(facts.readme).toBe(false);
  });

  it('takes the record, the text file and the replay of the chart itself', () => {
    const only = chart('song/n.bms');
    const record = { lamp: 'EASY', exScore: 20 } as const;
    const facts = resolveSceneChartFacts(library([only], ['song/n.bms', 'song/readme.txt']), only, {
      recordOf: () => record,
      replayExists: true,
    });
    expect(facts).toEqual({ record, siblings: [{ chart: only, lamp: 'EASY' }], readme: true, replayExists: true });
  });

  it('sees the charts a library gains as it loads', () => {
    const [normal, hyper] = [chart('song/n.bms'), chart('song/h.bms')];
    const loading = library([normal!]);
    expect(resolveSceneChartFacts(loading, normal!, { recordOf: () => undefined }).siblings).toHaveLength(1);
    loading.charts.push(hyper!);
    expect(resolveSceneChartFacts(loading, normal!, { recordOf: () => undefined }).siblings).toHaveLength(2);
  });

  it('passes on what the host tells of the chart and the player', () => {
    const only = chart('song/n.bms');
    const host = { ranking: { state: 'loaded', players: 3 }, hashes: { md5: 'm' }, app: { version: 'V' } } as const;
    expect(resolveSceneChartFacts(library([only]), only, { recordOf: () => undefined, host })).toMatchObject(host);
  });

  it('holds a chart of no library alone in its folder', () => {
    const lone = chart('song/n.bms');
    const facts = resolveSceneChartFacts(library([]), lone, { recordOf: () => ({ lamp: 'FAILED' }) });
    expect(facts.siblings).toEqual([{ chart: lone, lamp: 'FAILED' }]);
  });
});
