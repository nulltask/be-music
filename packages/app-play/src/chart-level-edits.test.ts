import { describe, expect, test } from 'vite-plus/test';
import type { LibraryChart } from '@be-music/player-scene-model';
import {
  applyChartLevelEdits,
  chartLevelKey,
  parseChartLevelEdits,
  stepChartLevel,
  storedChartLevelEdits,
} from './chart-level-edits.ts';
import { flushSharedStores } from './shared-store.ts';

const chart = (playLevel: number | string | undefined, difficulty?: number) =>
  ({
    chartPath: 'pack/a.bms',
    title: 'A',
    playLevel,
    chart: { metadata: difficulty !== undefined ? { difficulty } : {} },
  }) as unknown as LibraryChart;

describe('stepChartLevel', () => {
  test('steps the difficulty through 1-5, wrapping, and the level by 1 within 0-99', () => {
    expect(stepChartLevel(chart(3, 5), 'difficulty', 1)).toEqual({ difficulty: 1 });
    expect(stepChartLevel(chart(3, 1), 'difficulty', -1)).toEqual({ difficulty: 5 });
    expect(stepChartLevel(chart(3), 'difficulty', 1)).toEqual({ difficulty: 1 });
    expect(stepChartLevel(chart('★12', 2), 'level', 1)).toEqual({ difficulty: 2, playLevel: 13 });
    expect(stepChartLevel(chart(0), 'level', -1)).toEqual({ playLevel: 0 });
    expect(stepChartLevel(chart(99), 'level', 1)).toEqual({ playLevel: 99 });
  });
});

describe('the kept edits', () => {
  test('round-trip through storage, dropping what is out of range, and go over the charts', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    const target = chart(3, 2);
    storedChartLevelEdits(() => storage).change((edits) => {
      edits.set(chartLevelKey(target), { difficulty: 4, playLevel: 12 });
      edits.set('bad', { difficulty: 9 });
    });
    flushSharedStores();
    const edits = storedChartLevelEdits(() => storage).current;
    expect(edits).toEqual(new Map([[chartLevelKey(target), { difficulty: 4, playLevel: 12 }]]));
    applyChartLevelEdits([target], edits);
    expect(target.playLevel).toBe(12);
    expect(target.chart.metadata.difficulty).toBe(4);
    expect(parseChartLevelEdits('not json')).toEqual(new Map());
  });

  test('of two open tabs go over one another', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    const [first, second] = [storedChartLevelEdits(() => storage), storedChartLevelEdits(() => storage)];
    first.change((edits) => edits.set('a', { playLevel: 1 }));
    second.change((edits) => edits.set('b', { playLevel: 2 }));
    flushSharedStores();
    expect(Object.keys(JSON.parse([...values.values()][0]!) as object)).toEqual(['a', 'b']);
  });
});
