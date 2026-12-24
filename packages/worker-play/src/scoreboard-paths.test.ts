import { describe, expect, test } from 'vite-plus/test';
import { isScoreboardPath, librarySessionError } from './scoreboard-paths.ts';

test('refuses another session’s subscriptions and lets expired sessions renew', () => {
  for (const path of [
    '/api/v0/library/subscriptions',
    '/api/v0/library/subscriptions/package/p',
    '/api/v0/library/contains',
  ]) {
    expect(librarySessionError(path, 'account-a%2Fb', 'a/b')).toBeUndefined();
    expect(librarySessionError(path, 'account-a', 'b')).toBe(409);
    expect(librarySessionError(path, 'guest', 'a')).toBe(409);
    expect(librarySessionError(path, 'account-a', undefined)).toBe(401);
    expect(librarySessionError(path, 'guest', undefined)).toBeUndefined();
    expect(librarySessionError(path, null, 'a')).toBeUndefined();
  }
  expect(librarySessionError('/api/v0/me', 'guest', 'a')).toBeUndefined();
});

describe('isScoreboardPath', () => {
  test('takes the API, Better Auth included', () => {
    for (const path of ['/api/v0/me', '/api/auth/get-session']) {
      expect(isScoreboardPath(path)).toBe(true);
    }
  });

  test('leaves the player and the Scoreboard pages, which live on their own host', () => {
    for (const path of [
      '/',
      '/index.html',
      '/api',
      '/scoreboard',
      '/scoreboard/players/x',
      '/ffmpeg-core/ffmpeg-core.wasm',
      '/api/player-settings',
    ]) {
      expect(isScoreboardPath(path)).toBe(false);
    }
  });
});
