import { describe, expect, it } from 'vite-plus/test';
import { createEmptyJSON } from '@be-music/chart-source';
import type { ChartPlayVariant } from '@be-music/chart-model';
import { seedLibraryChartPlayVariant, type LibraryChart } from '@be-music/player-scene-model';
import { orderChartsByDifficulty } from './chart-order.ts';

function chart(
  chartPath: string,
  facts: { difficulty?: number; level?: string | number; variant?: ChartPlayVariant } = {},
): LibraryChart {
  const json = createEmptyJSON('bms');
  json.metadata.difficulty = facts.difficulty;
  const row = { id: chartPath, chartPath, playLevel: facts.level, totalNotes: 0, chart: json } as LibraryChart;
  seedLibraryChartPlayVariant(row, facts.variant ?? '7');
  return row;
}

const order = (charts: LibraryChart[]) => orderChartsByDifficulty(charts).map(({ chartPath }) => chartPath);

describe('orderChartsByDifficulty', () => {
  it('orders the charts of a folder by difficulty, not by file name', () => {
    expect(
      order([
        chart('S/another.bms', { difficulty: 4 }),
        chart('S/hyper.bms', { difficulty: 3 }),
        chart('S/normal.bms', { difficulty: 2 }),
      ]),
    ).toEqual(['S/normal.bms', 'S/hyper.bms', 'S/another.bms']);
  });

  it('puts fewer keys first, whatever the difficulty', () => {
    expect(
      order([
        chart('S/14.bms', { difficulty: 1, variant: '14' }),
        chart('S/7.bms', { difficulty: 2 }),
        chart('S/5.bms', { difficulty: 4, variant: '5' }),
      ]),
    ).toEqual(['S/5.bms', 'S/7.bms', 'S/14.bms']);
  });

  it('orders one difficulty by level as a number, a chart without a numeric level last', () => {
    expect(
      order([
        chart('S/a.bms', { difficulty: 5, level: '?' }),
        chart('S/b.bms', { difficulty: 5 }),
        chart('S/c.bms', { difficulty: 5, level: '12' }),
        chart('S/d.bms', { difficulty: 5, level: 9 }),
      ]),
    ).toEqual(['S/d.bms', 'S/c.bms', 'S/a.bms', 'S/b.bms']);
  });

  it('estimates a difficulty the chart does not name', () => {
    expect(order([chart('S/song_7a.bms'), chart('S/song_7n.bms'), chart('S/x.bms', { difficulty: 3 })])).toEqual([
      'S/song_7n.bms',
      'S/x.bms',
      'S/song_7a.bms',
    ]);
  });

  it('keeps folders apart, in the order they came', () => {
    const charts = [
      chart('B/2.bms', { difficulty: 4 }),
      chart('B/1.bms', { difficulty: 1 }),
      chart('A/2.bms', { difficulty: 3 }),
      chart('A/1.bms', { difficulty: 2 }),
    ];
    expect(order(charts)).toEqual(['B/1.bms', 'B/2.bms', 'A/1.bms', 'A/2.bms']);
    expect(charts[0]!.chartPath).toBe('B/2.bms');
  });
});
