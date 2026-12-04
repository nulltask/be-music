import { describe, expect, it } from 'vite-plus/test';
import { mapGaugeValues } from './gauge-tables.ts';

describe('mapGaugeValues', () => {
  it('maps each of the six deltas in order, with its index', () => {
    const seen: number[] = [];
    const mapped = mapGaugeValues([1, 2, 3, -4, -5, -6], (value, index) => {
      seen.push(index);
      return value * 10;
    });
    expect(mapped).toEqual([10, 20, 30, -40, -50, -60]);
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('leaves the source deltas as they were', () => {
    const values = [0.1, 0.1, 0.05, -2, -6, -2] as const;
    mapGaugeValues(values, (value) => Math.min(0, value));
    expect(values).toEqual([0.1, 0.1, 0.05, -2, -6, -2]);
  });
});
