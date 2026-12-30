import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  EXTERNAL_SOURCES_STORAGE_KEY,
  MAX_EXTERNAL_SOURCES,
  checkExternalURL,
  detectExternalSource,
  externalSourceList,
  isPrivateHost,
  limitedFetch,
  parseExternalSources,
  previewStoredCatalogs,
  readStoredExternalSources,
  registryPagePathOf,
  registryRequestOf,
} from './external-sources.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

const ID = '018bcfe5-6800-7000-8000-000000000010';
const REGISTRY = 'https://registry.be-music.app/';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('checkExternalURL', () => {
  test('keeps public HTTPS URLs without their fragment', () => {
    expect(checkExternalURL(' https://songs.example.com/catalog.json#top ')).toEqual({
      ok: true,
      url: 'https://songs.example.com/catalog.json',
    });
    expect(checkExternalURL('https://songs.example.com/c.json?page=2')).toMatchObject({ ok: true });
  });

  test('refuses what would leak or reach a private network', () => {
    expect(checkExternalURL('not a url')).toEqual({ ok: false, problem: 'invalid' });
    expect(checkExternalURL('http://songs.example.com/c.json')).toEqual({ ok: false, problem: 'not-https' });
    expect(checkExternalURL('https://ann:pw@songs.example.com/c.json')).toEqual({ ok: false, problem: 'credentials' });
    expect(checkExternalURL('https://localhost/c.json')).toEqual({ ok: false, problem: 'private-host' });
    expect(checkExternalURL('https://192.168.1.2/c.json')).toEqual({ ok: false, problem: 'private-host' });
    expect(checkExternalURL('https://songs.example.com/c.json?token=abc')).toEqual({ ok: false, problem: 'secret' });
    expect(checkExternalURL('https://s.example.com/c.json?X-Amz-Signature=1')).toEqual({
      ok: false,
      problem: 'secret',
    });
  });
});

describe('isPrivateHost', () => {
  test('tells local, private and reserved hosts from public ones', () => {
    for (const host of [
      'localhost',
      'nas',
      'printer.local',
      '10.0.0.1',
      '127.0.0.1',
      '172.20.0.1',
      '169.254.1.1',
      '[::1]',
      '0x7f000001',
      'api.internal',
    ]) {
      expect(isPrivateHost(host), host).toBe(true);
    }
    for (const host of ['music4.bemuse.ninja', '8.8.8.8', '172.32.0.1', 'example.com']) {
      expect(isPrivateHost(host), host).toBe(false);
    }
  });
});

describe('registryRequestOf', () => {
  test('reads the target of a Registry URL from its path', () => {
    expect(registryRequestOf(`${REGISTRY}tracks/${ID}`, REGISTRY)).toEqual({ type: 'track', id: ID });
    expect(registryRequestOf(`${REGISTRY}v0/catalogs/package/${ID}`, REGISTRY)).toEqual({
      type: 'package',
      id: ID,
    });
    expect(registryRequestOf(`${REGISTRY}v0/courses/${ID}`, REGISTRY)).toEqual({ type: 'course', id: ID });
    expect(registryRequestOf(`${REGISTRY}v0/tables/${ID}`, REGISTRY)).toEqual({ type: 'table', id: ID });
    expect(registryRequestOf(`${REGISTRY}v0/catalogs/bemuse/${ID}`, REGISTRY)).toBeUndefined();
    expect(registryRequestOf(`${REGISTRY}artists/ann`, REGISTRY)).toBeUndefined();
    expect(registryRequestOf(`https://elsewhere.example.com/tracks/${ID}`, REGISTRY)).toBeUndefined();
  });

  test('reads a Track page under its Publisher, as the address bar shows it', () => {
    for (const section of ['artists', 'users', 'teams']) {
      expect(registryRequestOf(`${REGISTRY}${section}/ann/tracks/${ID}`, REGISTRY)).toEqual({ type: 'track', id: ID });
    }
    expect(registryRequestOf(`${REGISTRY}artists/ann/tracks/one`, REGISTRY)).toBeUndefined();
    expect(registryRequestOf(`${REGISTRY}packages/ann/tracks/${ID}`, REGISTRY)).toBeUndefined();
  });
});

describe('registryPagePathOf', () => {
  test('names the pages only the Registry can tell the ID of', () => {
    for (const path of [
      '/artists/ann',
      '/users/ann',
      '/teams/duo',
      '/packages/best',
      '/courses/dan',
      '/tables/insane',
    ]) {
      expect(registryPagePathOf(new URL(`${path}?from=share`, REGISTRY).href, REGISTRY)).toBe(path);
    }
    expect(registryPagePathOf(`${REGISTRY}tables/insane/`, REGISTRY)).toBe('/tables/insane');
    expect(registryPagePathOf(`${REGISTRY}artists/%E9%9F%B3`, REGISTRY)).toBe('/artists/%E9%9F%B3');
  });

  test('leaves other URLs alone', () => {
    for (const path of ['', 'artists', 'tracks/one', 'tables/insane/header.json', 'studio/packages', 'v0/courses']) {
      expect(registryPagePathOf(`${REGISTRY}${path}`, REGISTRY)).toBeUndefined();
    }
    expect(registryPagePathOf('https://elsewhere.example.com/artists/ann', REGISTRY)).toBeUndefined();
  });
});

describe('stored external sources', () => {
  test('keep valid, distinct sources up to the limit', () => {
    const many = Array.from({ length: MAX_EXTERNAL_SOURCES + 5 }, (_, index) => ({
      url: `https://songs.example.com/${index}.json`,
      kind: 'catalog',
    }));
    expect(parseExternalSources(many)).toHaveLength(MAX_EXTERNAL_SOURCES);
    expect(
      parseExternalSources([
        { url: 'https://songs.example.com/a.json', kind: 'catalog' },
        { url: 'https://songs.example.com/a.json#x', kind: 'manifest' },
        { url: 'http://songs.example.com/b.json', kind: 'catalog' },
        { url: 'https://songs.example.com/c.json', kind: 'bemuse' },
        'https://songs.example.com/d.json',
      ]),
    ).toEqual([{ url: 'https://songs.example.com/a.json', kind: 'catalog' }]);
    const storage = memoryStorage();
    expect(readStoredExternalSources(storage)).toEqual([]);
    externalSourceList.change(() => [{ url: 'https://songs.example.com/r.json', kind: 'manifest' }], storage);
    expect(JSON.parse(storage.values.get(EXTERNAL_SOURCES_STORAGE_KEY)!)).toEqual([
      { url: 'https://songs.example.com/r.json', kind: 'manifest' },
    ]);
    expect(readStoredExternalSources(storage)).toEqual([{ url: 'https://songs.example.com/r.json', kind: 'manifest' }]);
    storage.values.set(EXTERNAL_SOURCES_STORAGE_KEY, '{');
    expect(readStoredExternalSources(storage)).toEqual([]);
  });
});

describe('limitedFetch', () => {
  test('sends no credentials and stops a body over the limit', async () => {
    let credentials: RequestCredentials | undefined;
    const base = async (_url: string, init?: RequestInit) => {
      credentials = init?.credentials;
      expect(init?.redirect).toBe('error');
      expect(init?.referrerPolicy).toBe('no-referrer');
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
      return new Response(new Uint8Array(64));
    };
    const small = await limitedFetch(base, { maxBytes: 64 })('https://songs.example.com/a.json', {
      headers: { Authorization: 'Bearer private' },
      redirect: 'follow',
      credentials: 'include',
    });
    expect(credentials).toBe('omit');
    expect((await small.arrayBuffer()).byteLength).toBe(64);
    await expect(limitedFetch(base, { maxBytes: 63 })('https://songs.example.com/a.json')).rejects.toThrow(
      'larger than 63 bytes',
    );
  });
});

describe('detectExternalSource', () => {
  test.each([
    'http://songs.example.com',
    'https://localhost/a',
    'https://songs.example.com/?refresh_token=private',
    'https://songs.example.com/?client_secret=private',
    'https://songs.example.com/?id_token=private',
  ])('rejects %s before contacting the server or proxy', async (url) => {
    let calls = 0;
    await expect(
      detectExternalSource(url, {
        fetch: async () => {
          calls++;
          return new Response();
        },
        pageHref: 'https://play.be-music.app/',
      }),
    ).rejects.toThrow('Invalid external source URL.');
    expect(calls).toBe(0);
  });
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  const served = (pages: Record<string, unknown>) => async (url: string) =>
    url in pages ? json(pages[url]) : new Response('missing', { status: 404 });

  test('tells a catalog, a Bemuse server and an unknown document apart', async () => {
    const catalog = {
      schemaVersion: '0.0.0',
      issuer: 'https://songs.example.com',
      target: { type: 'artist', id: ID, name: 'Ann' },
      revision: 1,
      updatedAt: '2026-12-07T00:00:00.000Z',
      entries: [],
    };
    const pageHref = 'https://play.be-music.app/';
    expect(
      await detectExternalSource('https://songs.example.com/catalog.json', {
        fetch: served({ 'https://songs.example.com/catalog.json': catalog }),
        pageHref,
      }),
    ).toEqual({ kind: 'catalog', url: 'https://songs.example.com/catalog.json', name: 'Ann' });
    // A Bemuse server given as its folder: the folder is no document, its index.json is.
    expect(
      await detectExternalSource('https://songs.example.com/server', {
        fetch: served({ 'https://songs.example.com/server/index.json': { songs: [] } }),
        pageHref,
      }),
    ).toEqual({ kind: 'bemuse', indexURL: 'https://songs.example.com/server/index.json' });
    expect(
      await detectExternalSource('https://songs.example.com/other.json', {
        fetch: served({ 'https://songs.example.com/other.json': { hello: 'world' } }),
        pageHref,
      }),
    ).toEqual({ kind: 'unknown' });
    await expect(
      detectExternalSource('https://songs.example.com/gone.json', { fetch: served({}), pageHref }),
    ).rejects.toThrow('HTTP 404');
  });
});

test('an empty set of stored catalogs needs no update requests', async () => {
  expect(await previewStoredCatalogs([], new Map(), new AbortController().signal)).toEqual({
    total: 0,
    changed: 0,
    failed: 0,
  });
});
