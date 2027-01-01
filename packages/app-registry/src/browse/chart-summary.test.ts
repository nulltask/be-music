import { describe, expect, test } from 'vite-plus/test';
import { chartsInOrder, modeKeys, summarizeCharts } from './chart-summary.ts';

describe('modeKeys', () => {
  test('reads the key count of each play mode layout id', () => {
    expect(['5', '7', '9-pms', '9-bme', '14', 'generic-6', 'generic-70'].map(modeKeys)).toEqual([
      5, 7, 9, 9, 14, 6, 70,
    ]);
    expect(modeKeys('unknown')).toBeUndefined();
  });
});

describe('chartsInOrder', () => {
  const order = (...charts: (Parameters<typeof chartsInOrder>[0][number] & { path: string })[]) =>
    chartsInOrder(charts, ({ path }) => path).map(({ path }) => path);

  test('lists each key mode together, fewest keys first, from the lowest level', () => {
    expect(
      order(
        { path: 'dp-10', mode: '14', level: 10 },
        { path: 'sp-11', mode: '7', level: 11 },
        { path: 'pms-3', mode: '9-pms', level: 3 },
        { path: 'sp-4', mode: '7', level: 4 },
        { path: 'dp-5', mode: '14', level: 5 },
        { path: '5k-7', mode: '5', level: 7 },
      ),
    ).toEqual(['5k-7', 'sp-4', 'sp-11', 'pms-3', 'dp-5', 'dp-10']);
  });

  test('settles the same level by difficulty, then by path', () => {
    const at = (path: string, difficulty?: number) => ({ path, mode: '7', level: 10, difficulty });
    expect(order(at('c'), at('b', 4), at('a', 4), at('z', 2))).toEqual(['z', 'a', 'b', 'c']);
  });

  test('puts a chart without a level or a mode after the others', () => {
    expect(
      order(
        { path: 'no-mode', mode: null, level: 1 },
        { path: 'no-level', mode: '7' },
        { path: 'unread', mode: '7', level: '' },
        { path: 'zero', mode: '7', level: 0 },
        { path: 'twelve', mode: '7', level: 12 },
      ),
    ).toEqual(['zero', 'twelve', 'no-level', 'unread', 'no-mode']);
  });

  test('reads the levels a page has as labels as numbers, and leaves its input alone', () => {
    const charts = [
      { path: 'a', mode: '7', level: '10' },
      { path: 'b', mode: '7', level: '9.5' },
      { path: 'c', mode: '7', level: '2' },
    ];
    expect(order(...charts)).toEqual(['c', 'b', 'a']);
    chartsInOrder(charts, ({ path }) => path);
    expect(charts.map(({ path }) => path)).toEqual(['a', 'b', 'c']);
  });
});

describe('summarizeCharts', () => {
  test('lists each mode once, fewest keys first, and spans the levels', () => {
    expect(
      summarizeCharts([{ mode: '14', level: 12 }, { mode: '7', level: 3 }, { mode: '7', level: 9 }, { mode: '5' }]),
    ).toEqual({ modes: ['5', '7', '14'], level: { min: 3, max: 12 } });
  });

  test('skips a missing or malformed mode or level', () => {
    expect(summarizeCharts([{ mode: '', level: Number.NaN }, { level: '7' }, {}])).toEqual({
      modes: [],
      level: null,
    });
    expect(summarizeCharts([])).toEqual({ modes: [], level: null });
  });
});
