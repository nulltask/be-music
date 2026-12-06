import { describe, expect, test } from 'vite-plus/test';
import { playEnvironment, playEnvironmentOfOrigin } from './app-environment.ts';

describe('playEnvironment', () => {
  test('follows the binding on any host', () => {
    expect(
      playEnvironment({ PLAY_ENVIRONMENT: 'preview', PUBLIC_ORIGIN: 'https://play-preview.someone.workers.dev' }),
    ).toBe('preview');
    expect(
      playEnvironment({ PLAY_ENVIRONMENT: 'production', PUBLIC_ORIGIN: 'https://play.preview.be-music.app' }),
    ).toBe('production');
  });

  test('falls back to the public origin without a known binding', () => {
    expect(playEnvironment({ PUBLIC_ORIGIN: 'https://play.preview.be-music.app' })).toBe('preview');
    expect(playEnvironment({ PLAY_ENVIRONMENT: 'staging', PUBLIC_ORIGIN: 'https://play.example' })).toBe('production');
  });
});

describe('playEnvironmentOfOrigin', () => {
  test('tells the preview Worker by its public origin', () => {
    expect(playEnvironmentOfOrigin('https://play.preview.be-music.app')).toBe('preview');
    expect(playEnvironmentOfOrigin('https://PLAY.preview.be-music.app/')).toBe('preview');
  });

  test('takes any other origin as production', () => {
    for (const origin of ['https://play.be-music.app', 'https://scoreboard.preview.be-music.app', 'http://localhost']) {
      expect(playEnvironmentOfOrigin(origin)).toBe('production');
    }
  });
});
