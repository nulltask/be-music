import { describe, expect, test } from 'vite-plus/test';
import { isScoreboardPath } from './scoreboard-paths.ts';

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
