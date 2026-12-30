import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { parseTableChartPicks, TableChartPicks } from './table-chart-picks.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

describe('table chart picks', () => {
  test('reads picks back, leaving out anything malformed', () => {
    expect([...parseTableChartPicks('{"a":"https://r.example d1","b":1}')]).toEqual([['a', 'https://r.example d1']]);
    for (const raw of [null, '', 'x', '[]', '1']) expect(parseTableChartPicks(raw).size).toBe(0);
  });

  test('keeps the picks of two open tabs', () => {
    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    };
    const entry = (id: string) => ({ issuer: 'https://r.example', entry: { distributionId: id } }) as never;
    const entries = [entry('d1'), entry('d2')];
    const first = new TableChartPicks(() => storage);
    const second = new TableChartPicks(() => storage);
    first.set('a', entries[0]!);
    second.set('b', entries[1]!);
    const later = new TableChartPicks(() => storage);
    expect(later.of('a', entries)).toBe(entries[0]);
    expect(later.of('b', entries)).toBe(entries[1]);
  });

  test('keeps picks for the visit when storage is blocked', () => {
    const picks = new TableChartPicks(() => {
      throw new Error('blocked');
    });
    const entry = (id: string) => ({ issuer: 'https://r.example', entry: { distributionId: id } }) as never;
    const entries = [entry('d1'), entry('d2')];
    expect(picks.of('k', entries)).toBeUndefined();
    picks.set('k', entries[1]!);
    expect(picks.of('k', entries)).toBe(entries[1]);
  });
});
