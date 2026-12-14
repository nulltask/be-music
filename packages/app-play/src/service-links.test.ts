import { describe, expect, test } from 'vite-plus/test';
import {
  footerServiceOrigins,
  scoreboardAvatarURL,
  scoreboardLink,
  siteOfPlayHost,
  registryOrigin,
  isRegistryIssuer,
} from './service-links.ts';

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

describe('configured origins', () => {
  const origins = {
    dashboard: 'https://dashboard.someone.workers.dev',
    scoreboard: 'https://scoreboard.someone.workers.dev',
  };

  test('the configured Scoreboard wins over the host', () => {
    expect(scoreboardLink('/players/abc', 'play.someone.workers.dev', origins)).toBe(
      'https://scoreboard.someone.workers.dev/players/abc',
    );
    expect(scoreboardAvatarURL('/players/abc/avatar', 'play.be-music.app', origins)).toBe(
      'https://scoreboard.someone.workers.dev/players/abc/avatar',
    );
  });

  test('a malformed configured Scoreboard falls back to the host', () => {
    expect(scoreboardLink('/', 'play.be-music.app', { scoreboard: 'not a url' })).toBe(
      'https://scoreboard.be-music.app/',
    );
  });

  test('the footer links the configured services', () => {
    expect(footerServiceOrigins({ ...origins, registry: 'https://registry.someone.workers.dev' })).toEqual({
      dashboard: 'https://dashboard.someone.workers.dev/',
      scoreboard: 'https://scoreboard.someone.workers.dev/',
      registry: 'https://registry.someone.workers.dev/',
    });
    expect(footerServiceOrigins({})).toEqual({});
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

describe('registryOrigin', () => {
  test('follows the configured Registry, else the site next to the player', () => {
    expect(registryOrigin('play.be-music.app', { registry: 'https://registry.example/x' })).toBe(
      'https://registry.example',
    );
    expect(registryOrigin('play.preview.be-music.app', {})).toBe('https://registry.preview.be-music.app');
    expect(registryOrigin('localhost', {})).toBe('https://registry.be-music.app');
  });
});

test('routes only configured avatar images through the preview player', () => {
  const hostname = 'play.preview.be-music.app';
  const dashboard = 'https://preview.be-music.app';
  const scoreboard = 'https://scoreboard.preview.be-music.app';
  const origins = { dashboard, scoreboard, sameOriginAvatars: true };
  const path = '/profiles/nulltask/avatar?v=g';
  expect(scoreboardAvatarURL(dashboard + path, hostname, origins)).toBe(path);
  expect(scoreboardAvatarURL('/players/a_b/avatar?v=123', hostname, origins)).toBe('/players/a_b/avatar?v=123');
  expect(scoreboardAvatarURL(dashboard + path, hostname, { dashboard, scoreboard })).toBe(dashboard + path);
  for (const other of [
    scoreboard + path,
    'https://cdn.example' + path,
    dashboard + '/profiles/nulltask',
    dashboard + path.replace('/avatar', '/avatar/extra'),
  ]) {
    expect(scoreboardAvatarURL(other, hostname, origins)).toBe(other);
  }
});

describe('isRegistryIssuer', () => {
  test('matches the Registry by origin only', () => {
    expect(isRegistryIssuer('https://registry.be-music.app', 'https://registry.be-music.app/')).toBe(true);
    expect(isRegistryIssuer('https://registry.example', 'https://registry.be-music.app')).toBe(false);
    expect(isRegistryIssuer('not a url', 'https://registry.be-music.app')).toBe(false);
  });
});
