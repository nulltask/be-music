import { describe, expect, test } from 'vite-plus/test';
import {
  FAVORITES_STORAGE_KEY,
  parseStoredFavorites,
  readStoredFavorites,
  storedFavorites,
} from './favorites-storage.ts';
import { flushSharedStores } from '../shared-store.ts';

describe('favorites storage', () => {
  test('reads the charts and the music marked, each once', () => {
    expect(parseStoredFavorites('{"music":["m","m"],"charts":["c",2]}')).toEqual({ music: ['m'], charts: ['c'] });
    expect(parseStoredFavorites('[]')).toEqual({ music: [], charts: [] });
    expect(parseStoredFavorites('broken')).toEqual({ music: [], charts: [] });
    expect(parseStoredFavorites(undefined)).toEqual({ music: [], charts: [] });
  });

  test('keeps the favourites in storage', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (k: string, v: string) => void values.set(k, v),
    };
    storedFavorites.change(() => ({ music: ['m'], charts: ['c'], courses: ['dan'] }), storage);
    flushSharedStores();
    expect(JSON.parse(values.get(FAVORITES_STORAGE_KEY)!)).toEqual({ music: ['m'], charts: ['c'], courses: ['dan'] });
    expect(readStoredFavorites(storage)).toEqual({ music: ['m'], charts: ['c'], courses: ['dan'] });
  });
});
