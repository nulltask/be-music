import { describe, expect, test } from 'vite-plus/test';
import {
  SOUND_FONT_CACHE_NAME,
  staleFontURLs,
  staleSoundFontURLs,
  FONT_CACHE_NAME,
  currentCacheNames,
  ffmpegCoreCacheName,
  ffmpegCoreURLs,
  isCacheableResponse,
  routeRequest,
  shellCacheName,
  staleCacheNames,
  type PrecacheManifest,
  type RequestFacts,
} from './routes.ts';

const ORIGIN = 'https://play.be-music.app';
const PRECACHED = new Set([
  '/',
  '/favicon.svg',
  '/favicon.svg?v=abcd',
  '/manifest.webmanifest?v=abcd',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/acknowledgements.json',
]);

function get(path: string, facts: Partial<RequestFacts> = {}): RequestFacts {
  return {
    url: path.startsWith('http') ? path : `${ORIGIN}${path}`,
    method: 'GET',
    mode: 'cors',
    destination: '',
    hasRange: false,
    ...facts,
  };
}

function navigate(path: string, facts: Partial<RequestFacts> = {}): RequestFacts {
  return get(path, { mode: 'navigate', destination: 'document', ...facts });
}

const route = (facts: RequestFacts) => routeRequest(facts, ORIGIN, PRECACHED);

describe('routeRequest', () => {
  test('answers a page load of the app with the shell, query string and all', () => {
    for (const path of [
      '/',
      '/?music=https%3A%2F%2Fhost%2Fsong.zip&skin=https%3A%2F%2Fhost%2Ftheme.zip',
      '/index.html',
      '/a/b',
    ]) {
      expect(route(navigate(path))).toBe('shell-navigation');
    }
  });

  test('leaves the Worker routes to the network, page loads included', () => {
    for (const path of [
      '/api/auth/sign-in?returnTo=%2F',
      '/api/auth/get-session',
      '/api/auth/callback?code=x',
      '/api/player-settings',
      '/api/v0/me',
      '/api',
      '/__url-load-proxy?url=https%3A%2F%2Fhost%2Fsong.zip',
    ]) {
      expect(route(get(path))).toBe('network');
      expect(route(navigate(path))).toBe('network');
    }
  });

  test('keeps the embed page out of the app', () => {
    for (const path of ['/embed', '/embed/', '/embed/?track=abc', '/embed/index.html']) {
      expect(route(navigate(path))).toBe('network');
      expect(route(get(path))).toBe('network');
    }
  });

  test('never handles a write, a range request or the worker script', () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
      expect(route(get('/assets/main-abc.js', { method }))).toBe('network');
      expect(route(navigate('/', { method }))).toBe('network');
    }
    expect(route(get('/ffmpeg-core/0.12.10/ffmpeg-core.wasm', { hasRange: true }))).toBe('network');
    expect(route(get('/sw.js'))).toBe('network');
    expect(route(get('/session-renewed'))).toBe('network');
  });

  test('leaves page loads of files and frames to the network', () => {
    expect(route(navigate('/favicon.svg'))).toBe('network');
    expect(route(navigate('/assets/main-abc.js'))).toBe('network');
    expect(route(navigate('/', { destination: 'iframe' }))).toBe('network');
  });

  test('caches the hashed build assets, the precached files and the ffmpeg core', () => {
    expect(route(get('/assets/main-abc.js', { destination: 'script' }))).toBe('hashed-asset');
    expect(route(get('/assets/compute-worker-abc.js', { destination: 'worker' }))).toBe('hashed-asset');
    expect(route(get('/favicon.svg'))).toBe('precached');
    expect(route(get('/manifest.webmanifest', { destination: 'manifest' }))).toBe('precached');
    expect(route(get('/acknowledgements.json'))).toBe('precached');
    expect(route(get('/ffmpeg-core/0.12.10/ffmpeg-core.js'))).toBe('ffmpeg-core');
    expect(route(get('/ffmpeg-core/0.12.10/ffmpeg-core.wasm'))).toBe('ffmpeg-core');
  });

  test('caches the default SoundFont when a chart asks for it', () => {
    expect(route(get('/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe'))).toBe('soundfont');
    expect(route(get('/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe?v=2'))).toBe('network');
    expect(route(get('/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe', { hasRange: true }))).toBe('network');
  });

  test('serves the exact versioned icon and manifest URLs offline', () => {
    expect(route(get('/favicon.svg?v=abcd'))).toBe('precached');
    expect(route(get('/manifest.webmanifest?v=abcd', { destination: 'manifest' }))).toBe('precached');
    expect(route(get('/manifest.webmanifest?v=newer'))).toBe('network');
  });

  test('sends an unlisted file, or a precached one with a query, to the network', () => {
    expect(route(get('/favicon.svg?v=2'))).toBe('network');
    expect(route(get('/ffmpeg-core/0.12.10/ffmpeg-core.wasm?v=2'))).toBe('network');
    expect(route(get('/robots.txt'))).toBe('network');
  });

  test('keeps the UI fonts apart from the other build assets', () => {
    expect(route(get('/assets/orbitron-latin-400-normal-abc.woff2', { destination: 'font' }))).toBe('font-file');
    expect(route(get('/assets/main-abc.css', { destination: 'style' }))).toBe('hashed-asset');
  });

  test('leaves every other origin to the network', () => {
    for (const url of [
      'https://host.example/song.zip',
      'https://scoreboard.be-music.app/api/v0/charts',
      'https://accounts.be-music.app/api/auth/session',
      'https://fonts.gstatic.com/s/orbitron/v31/abc.woff2',
      'https://play.preview.be-music.app/assets/main-abc.js',
      'https://play.preview.be-music.app/assets/orbitron-latin-400-normal-abc.woff2',
    ]) {
      expect(route(get(url))).toBe('network');
    }
  });

  test('leaves a URL it cannot read to the network', () => {
    expect(route(get('not a url'))).toBe('network');
  });
});

describe('isCacheableResponse', () => {
  test('stores complete successful answers', () => {
    expect(isCacheableResponse({ status: 200, type: 'basic' })).toBe(true);
    expect(isCacheableResponse({ status: 200, type: 'cors' })).toBe(true);
  });

  test('never stores errors, partial content or redirects', () => {
    expect(isCacheableResponse({ status: 404, type: 'basic' })).toBe(false);
    expect(isCacheableResponse({ status: 206, type: 'basic' })).toBe(false);
    expect(isCacheableResponse({ status: 0, type: 'opaqueredirect' })).toBe(false);
  });

  test('never stores an opaque answer', () => {
    expect(isCacheableResponse({ status: 0, type: 'opaque' })).toBe(false);
  });
});

describe('cache names', () => {
  const manifest: PrecacheManifest = { version: 'v2', urls: ['/'], ffmpegCoreVersion: '0.12.10', fontFiles: [] };

  test('name the shell by deploy and the ffmpeg core by version', () => {
    expect(currentCacheNames(manifest)).toEqual([
      shellCacheName('v2'),
      ffmpegCoreCacheName('0.12.10'),
      FONT_CACHE_NAME,
      SOUND_FONT_CACHE_NAME,
    ]);
    expect(shellCacheName('v2')).not.toBe(shellCacheName('v1'));
  });

  test("drop the earlier deploys' caches and keep the current ones and other caches on the origin", () => {
    const existing = [
      shellCacheName('v1'),
      shellCacheName('v2'),
      ffmpegCoreCacheName('0.12.9'),
      ffmpegCoreCacheName('0.12.10'),
      FONT_CACHE_NAME,
      SOUND_FONT_CACHE_NAME,
      'some-other-cache',
    ];
    expect(staleCacheNames(existing, manifest)).toEqual([shellCacheName('v1'), ffmpegCoreCacheName('0.12.9')]);
  });

  test('drop the cache of the core under its earlier URLs, which had no version', () => {
    const earlier = 'be-music-play-ffmpeg-0.12.10';
    expect(staleCacheNames([earlier, ffmpegCoreCacheName('0.12.10')], manifest)).toEqual([earlier]);
  });

  test('drop the caches of the Google Fonts the player loaded before it bundled its own', () => {
    const earlier = ['be-music-play-fonts', 'be-music-play-fonts-v2'];
    expect(staleCacheNames([...earlier, FONT_CACHE_NAME], manifest)).toEqual(earlier);
  });
});

test('keeps the SoundFont cache to the font asked for', () => {
  const origin = 'https://play.be-music.app/soundfont/';
  expect(staleSoundFontURLs([`${origin}old.sfe`, `${origin}new.sfe`], `${origin}new.sfe`)).toEqual([
    `${origin}old.sfe`,
  ]);
  expect(staleSoundFontURLs([], `${origin}new.sfe`)).toEqual([]);
});

test('drops the cached fonts a build no longer names', () => {
  const origin = 'https://play.be-music.app';
  expect(staleFontURLs([`${origin}/assets/a-1.woff2`, `${origin}/assets/a-2.woff2`], ['/assets/a-2.woff2'])).toEqual([
    `${origin}/assets/a-1.woff2`,
  ]);
  expect(staleFontURLs([], ['/assets/a-2.woff2'])).toEqual([]);
});

test('caches the ffmpeg core the player loads, which the ffmpeg route answers', () => {
  const origin = 'https://play.be-music.app';
  for (const path of ffmpegCoreURLs('0.12.10')) {
    expect(
      routeRequest(
        { url: origin + path, method: 'GET', mode: 'cors', destination: '', hasRange: false },
        origin,
        new Set(),
      ),
    ).toBe('ffmpeg-core');
  }
});
