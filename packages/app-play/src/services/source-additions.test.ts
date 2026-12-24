import { afterEach, expect, test, vi } from 'vite-plus/test';
import { setLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
import { recordSourceAddition, sourceAddedAt } from './source-additions.ts';

afterEach(() => {
  setLibraryOwner(undefined);
  vi.unstubAllGlobals();
});

test('only remembers explicit dates for the verified profile and forgets removed URLs', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  const url = 'https://example.com/server/index.json';
  setLibraryOwner('guest');
  recordSourceAddition(url, 123);
  expect(sourceAddedAt(url)).toBe(123);
  expect([...data.keys()].join('')).not.toContain('example.com');
  setLibraryOwner('account-a');
  expect(sourceAddedAt(url)).toBeUndefined();
  setLibraryOwner(UNVERIFIED_OWNER);
  recordSourceAddition(url, 456);
  expect(sourceAddedAt(url)).toBeUndefined();
  setLibraryOwner('guest');
  recordSourceAddition(url, undefined);
  expect(data.size).toBe(0);
});
