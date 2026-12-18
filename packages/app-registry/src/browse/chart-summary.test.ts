import { describe, expect, test } from 'vite-plus/test';
import { modeKeys, summarizeCharts } from './chart-summary.ts';

describe('modeKeys', () => {
  test('reads the key count of each play mode layout id', () => {
    expect(['5', '7', '9-pms', '9-bme', '14', 'generic-6', 'generic-70'].map(modeKeys)).toEqual([
      5, 7, 9, 9, 14, 6, 70,
    ]);
    expect(modeKeys('unknown')).toBeUndefined();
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
