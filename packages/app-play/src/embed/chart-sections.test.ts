import { describe, expect, it } from 'vite-plus/test';
import type { LibraryChart } from '@be-music/player-scene-model';
import { embedChartSections } from './chart-sections.ts';

const chart = (chartPath: string) => ({ id: chartPath, chartPath }) as LibraryChart;
const release = (folder: string) => ({ folder, title: `Title ${folder}`, artist: `Artist ${folder}` });

describe('embedChartSections', () => {
  it('heads each release of several charts, in the order of the releases', () => {
    const charts = [chart('B/1.bms'), chart('B/sub/2.bms'), chart('A/1.bms'), chart('A/2.bms'), chart('AB/1.bms')];
    expect(embedChartSections(charts, [release('B'), release('A')])).toEqual([
      { title: 'Title B', artist: 'Artist B', chartIds: ['B/1.bms', 'B/sub/2.bms'] },
      { title: 'Title A', artist: 'Artist A', chartIds: ['A/1.bms', 'A/2.bms'] },
    ]);
  });

  it('leaves a release of one chart without a section', () => {
    const charts = [chart('A/1.bms'), chart('B/1.bms'), chart('B/2.bms')];
    expect(embedChartSections(charts, [release('A'), release('B')])?.map(({ title }) => title)).toEqual(['Title B']);
  });

  it('has no sections for a single release', () => {
    expect(embedChartSections([chart('A/1.bms'), chart('A/2.bms')], [release('A')])).toBeUndefined();
  });
});
