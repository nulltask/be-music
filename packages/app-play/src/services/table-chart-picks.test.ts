import { describe, expect, test } from 'vite-plus/test';
import { parseTableChartPicks, TableChartPicks } from './table-chart-picks.ts';

describe('table chart picks', () => {
  test('reads picks back, leaving out anything malformed', () => {
    expect([...parseTableChartPicks('{"a":"https://r.example d1","b":1}')]).toEqual([['a', 'https://r.example d1']]);
    for (const raw of [null, '', 'x', '[]', '1']) expect(parseTableChartPicks(raw).size).toBe(0);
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
