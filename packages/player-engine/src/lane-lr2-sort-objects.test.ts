import { describe, expect, test } from 'vite-plus/test';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { applyOpeningMeasure } from './core/opening-measure.ts';
import { resolvePlayChart } from './core/play-chart.ts';
import { collectLR2SortObjects } from './lane-lr2-sort-objects.ts';

/** The chart as a play under `mode` resolves it. */
function prepare(lines: readonly string[], mode: 'lr2' | 'OFF'): ResolvedChart {
  const opening = resolvePlayChart(parseBMS(['#BPM 120', '#WAV01 a.wav', '#BMP01 a.png', ...lines].join('\n')));
  return resolveChart(applyOpeningMeasure(opening, mode).chart);
}

describe('collectLR2SortObjects', () => {
  test('lists 1,000 measure records and a BGA object at the start of a chart without BGA', () => {
    const chart = prepare(['#00111:01'], 'lr2');
    const objects = collectLR2SortObjects(chart);
    expect(objects.filter((object) => object.op === 2)).toHaveLength(1000);
    expect(objects.filter((object) => object.op === 4)).toEqual([{ order: 0, timeMs: 0, op: 4 }]);
    // A course stage gets no such object.
    expect(collectLR2SortObjects(chart, true).filter((object) => object.op === 4)).toEqual([]);
  });

  test.each([
    ['without BGA', ['#00011:01', '#00111:01']],
    ['with BGA, BGM and a tempo change', ['#00001:01', '#00004:01', '#00011:01', '#00103:F0', '#00111:01']],
  ])('a moved chart %s sorts the same objects one measure later', (_name, lines) => {
    const written = collectLR2SortObjects(prepare(lines, 'OFF'));
    const moved = collectLR2SortObjects(prepare(lines, 'lr2'));
    // Measure 0 is four beats long and lasts two seconds at 120 BPM.
    expect(moved).toEqual(
      written.map((object) => ({ ...object, order: object.order! + 4, timeMs: object.timeMs + 2000 })),
    );
  });
});
