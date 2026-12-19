import { describe, expect, test } from 'vite-plus/test';
import {
  initialPlayerLanguage,
  PLAYER_LANGUAGE_STORAGE_KEY,
  readStoredPlayerLanguage,
  storePlayerLanguage,
  takeLanguageLink,
} from './player-language.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const blocked = {
  getItem: (): string | null => {
    throw new Error('SecurityError');
  },
  setItem: (): void => {
    throw new Error('QuotaExceededError');
  },
};

describe('the language kept for the next visit', () => {
  test('round-trips a pick, and reads nothing from another value', () => {
    const storage = memoryStorage();
    expect(readStoredPlayerLanguage(storage)).toBeUndefined();
    storePlayerLanguage('ja', storage);
    expect(storage.values.get('be-music.lang')).toBe('ja');
    expect(readStoredPlayerLanguage(storage)).toBe('ja');
    expect(readStoredPlayerLanguage(memoryStorage({ [PLAYER_LANGUAGE_STORAGE_KEY]: 'fr' }))).toBeUndefined();
  });

  test('blocked storage reads nothing and stores nothing, without throwing', () => {
    expect(readStoredPlayerLanguage(blocked)).toBeUndefined();
    expect(() => storePlayerLanguage('ja', blocked)).not.toThrow();
  });
});

describe('initialPlayerLanguage', () => {
  test('starts in the language picked before, whatever the browser prefers', () => {
    expect(initialPlayerLanguage('ja', ['en-US'])).toBe('ja');
    expect(initialPlayerLanguage('en', ['ja-JP'])).toBe('en');
  });

  test('else in the first language of the browser the player has, and English when it has none', () => {
    expect(initialPlayerLanguage(undefined, ['ja-JP', 'en'])).toBe('ja');
    expect(initialPlayerLanguage(undefined, ['en-US', 'ja'])).toBe('en');
    expect(initialPlayerLanguage(undefined, ['fr-FR', 'ja'])).toBe('ja');
    expect(initialPlayerLanguage(undefined, ['fr-FR'])).toBe('en');
    expect(initialPlayerLanguage(undefined, [])).toBe('en');
  });
});

describe('takeLanguageLink', () => {
  test('takes the language and leaves the rest of the address', () => {
    expect(takeLanguageLink('https://play.be-music.app/?release=r1&lang=ja&resolution=1#top')).toEqual({
      lang: 'ja',
      href: 'https://play.be-music.app/?release=r1&resolution=1#top',
    });
  });

  test('takes nothing without a language the player has', () => {
    expect(takeLanguageLink('https://play.be-music.app/?release=r1')).toBeUndefined();
    expect(takeLanguageLink('https://play.be-music.app/?lang=fr')).toBeUndefined();
  });
});
