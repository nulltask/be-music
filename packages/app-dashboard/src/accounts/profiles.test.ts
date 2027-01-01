import { describe, expect, test } from 'vite-plus/test';
import { keptDisplayName, welcomeNextPath } from './profiles.ts';

describe('welcomeNextPath', () => {
  test('keeps a path on this host', () => {
    expect(welcomeNextPath('/account')).toBe('/account');
    expect(welcomeNextPath('/')).toBe('/');
  });

  test('sends anything else to the account page', () => {
    for (const next of [null, undefined, '', 'account', '//evil.example', '/\\evil.example', 'https://evil.example/']) {
      expect(welcomeNextPath(next)).toBe('/account');
    }
  });

  test('reads the path as the browser that opens it does', () => {
    // The parser drops tabs and line breaks, takes a backslash for a slash and resolves dot segments.
    for (const next of ['/\t/other.example', '/\n/other.example', '/\t\\other.example', '/.//other.example', '//']) {
      expect(welcomeNextPath(next)).toBe('/account');
    }
    expect(welcomeNextPath('/account?saved=1#name')).toBe('/account?saved=1#name');
  });
});

describe('keptDisplayName', () => {
  test("renames a guest's placeholder and keeps a chosen name", () => {
    expect(keptDisplayName('Anonymous')).toBe('Player');
    expect(keptDisplayName('Taro')).toBe('Taro');
    expect(keptDisplayName('Player')).toBe('Player');
  });
});
