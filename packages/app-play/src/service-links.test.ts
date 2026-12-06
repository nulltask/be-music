import { describe, expect, test } from 'vite-plus/test';
import { scoreboardAvatarURL, scoreboardLink, siteOfPlayHost } from './service-links.ts';

describe('siteOfPlayHost', () => {
  test('finds the site under a play host, preview included', () => {
    expect(siteOfPlayHost('play.be-music.app')).toBe('be-music.app');
    expect(siteOfPlayHost('play.preview.be-music.app')).toBe('preview.be-music.app');
    expect(siteOfPlayHost('PLAY.be-music.app')).toBe('be-music.app');
  });

  test('is undefined elsewhere', () => {
    expect(siteOfPlayHost('localhost')).toBeUndefined();
    expect(siteOfPlayHost('feature-x-play-preview.be-music.workers.dev')).toBeUndefined();
    expect(siteOfPlayHost('be-music.app')).toBeUndefined();
  });
});

describe('scoreboardAvatarURL', () => {
  test('resolves a Scoreboard path against the Scoreboard of this environment', () => {
    expect(scoreboardAvatarURL('/players/abc/avatar?v=g', 'play.preview.be-music.app')).toBe(
      'https://scoreboard.preview.be-music.app/players/abc/avatar?v=g',
    );
  });

  test('keeps an absolute URL', () => {
    expect(scoreboardAvatarURL('https://cdn.example/a.png', 'play.be-music.app')).toBe('https://cdn.example/a.png');
  });
});

describe('scoreboardLink', () => {
  test('points at the Scoreboard host next to a play host', () => {
    expect(scoreboardLink('/players/abc', 'play.be-music.app')).toBe('https://scoreboard.be-music.app/players/abc');
    expect(scoreboardLink('/', 'play.preview.be-music.app')).toBe('https://scoreboard.preview.be-music.app/');
  });

  test('a branch Preview URL of the preview Player links the preview Scoreboard', () => {
    expect(scoreboardLink('/', 'feature-x-play-preview.be-music.workers.dev')).toBe(
      'https://scoreboard.preview.be-music.app/',
    );
  });

  test('anywhere else links production', () => {
    expect(scoreboardLink('/players/abc', 'localhost')).toBe('https://scoreboard.be-music.app/players/abc');
  });
});
