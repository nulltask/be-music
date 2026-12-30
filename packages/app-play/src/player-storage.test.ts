import { expect, test } from 'vite-plus/test';
import { clearPlayerSettings } from './player-storage.ts';

function storage(entries: Record<string, string>) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

test('a settings reset keeps what was played: the best records, the dan ranks and the totals', () => {
  const kept = {
    'be-music.chart-best-records': 'records',
    'be-music.dan-ranks': 'ranks',
    'be-music.player-totals': 'totals',
  };
  const source = storage({ 'be-music.option-settings': 'options', 'be-music.volumes': 'volumes', ...kept });
  expect(clearPlayerSettings(source)).toBe(2);
  expect(Object.fromEntries(source.values)).toEqual(kept);
});
