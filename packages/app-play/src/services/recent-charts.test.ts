import { describe, expect, test } from 'vite-plus/test';
import {
  parseRecentChartIds,
  readRecentChartIds,
  RECENT_CHARTS_LIMIT,
  RECENT_CHARTS_STORAGE_KEY,
  storeRecentChartIds,
  withRecentChart,
} from './recent-charts.ts';

describe('recent charts', () => {
  test('puts a chart first, once, and keeps the newest ones', () => {
    expect(withRecentChart(['a', 'b'], 'b')).toEqual(['b', 'a']);
    const many = Array.from({ length: RECENT_CHARTS_LIMIT }, (_, index) => `c${index}`);
    expect(withRecentChart(many, 'new')).toHaveLength(RECENT_CHARTS_LIMIT);
    expect(withRecentChart(many, 'new')[0]).toBe('new');
  });

  test('reads only a list of ids back', () => {
    expect(parseRecentChartIds('["a", 1, "", "b"]')).toEqual(['a', 'b']);
    expect(parseRecentChartIds('{"a":1}')).toEqual([]);
    expect(parseRecentChartIds('not json')).toEqual([]);
    expect(parseRecentChartIds(null)).toEqual([]);
  });

  test('keeps the list in storage', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (k: string, v: string) => void values.set(k, v),
    };
    storeRecentChartIds(['a'], storage);
    expect(values.get(RECENT_CHARTS_STORAGE_KEY)).toBe('["a"]');
    expect(readRecentChartIds(storage)).toEqual(['a']);
  });
});
