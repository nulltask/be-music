import type { LibraryChart } from '@be-music/player-scene-model';
import { expect, test } from 'vite-plus/test';
import { dateLibraryCharts } from './chart-additions.ts';

const chart = (sourceId: string, chartPath: string) => ({ id: `${sourceId}:${chartPath}`, sourceId, chartPath });

test('dates a remembered folder’s charts by its walks, others by when their source was added, and the rest not', () => {
  const charts = [
    chart('folder', 'Pack/a.bms'),
    chart('folder', 'Pack/b.bms'),
    chart('zip', 'c.bms'),
  ] as LibraryChart[];
  const dates = { addedAtMs: (path: string) => (path === 'Pack/a.bms' ? 100 : undefined) };
  const added = new Map([
    ['folder:Pack/a.bms', 900],
    ['zip:c.bms', 500],
  ]);
  dateLibraryCharts(charts, [{ sourceIds: ['folder'], chartDates: dates }, { sourceIds: ['zip'] }], added);
  expect(charts.map((each) => each.addedAtMs)).toEqual([100, undefined, 500]);
  // A source that left the player's additions loses its date.
  dateLibraryCharts(charts, [], new Map());
  expect(charts.map((each) => each.addedAtMs)).toEqual([undefined, undefined, undefined]);
});
