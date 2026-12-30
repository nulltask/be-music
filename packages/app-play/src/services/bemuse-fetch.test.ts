import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  BEMUSE_PROXIED_ORIGINS_STORAGE_KEY,
  bemuseProxyURL,
  createBemuseFetcher,
  createStoredBemuseProxiedOrigins,
  readResponseBytes,
} from './bemuse-fetch.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

const PAGE = 'https://play.example/';

describe('bemuseProxyURL', () => {
  test('routes another https origin through the page’s proxy', () => {
    expect(bemuseProxyURL('https://music.example.com/a b.json', PAGE)).toBe(
      'https://play.example/__url-load-proxy?url=https%3A%2F%2Fmusic.example.com%2Fa%2520b.json',
    );
  });

  test('leaves same-origin, plain-http and page-less reads alone', () => {
    expect(bemuseProxyURL('https://play.example/x.json', PAGE)).toBeUndefined();
    expect(bemuseProxyURL('http://music.example.com/x.json', PAGE)).toBeUndefined();
    expect(bemuseProxyURL('https://music.example.com/x.json', undefined)).toBeUndefined();
  });
});

describe('createBemuseFetcher', () => {
  test('retries a blocked read through the proxy and sends that origin there from then on', async () => {
    const requested: string[] = [];
    const fetcher = createBemuseFetcher({
      pageHref: PAGE,
      proxiedOrigins: createStoredBemuseProxiedOrigins(undefined),
      fetch: async (url) => {
        requested.push(url);
        if (url.startsWith('https://music.example.com/')) throw new TypeError('Failed to fetch');
        return new Response('ok');
      },
    });
    expect(new TextDecoder().decode(await fetcher.bytes('https://music.example.com/a'))).toBe('ok');
    await fetcher.bytes('https://music.example.com/b');
    expect(requested).toEqual([
      'https://music.example.com/a',
      'https://play.example/__url-load-proxy?url=https%3A%2F%2Fmusic.example.com%2Fa',
      'https://play.example/__url-load-proxy?url=https%3A%2F%2Fmusic.example.com%2Fb',
    ]);
  });

  test('reports an HTTP failure and answers exists() by status', async () => {
    const fetcher = createBemuseFetcher({
      pageHref: PAGE,
      fetch: async (url) => new Response('', { status: url.endsWith('/here') ? 200 : 404 }),
    });
    await expect(fetcher.json('https://music.example.com/gone')).rejects.toThrow(/HTTP 404/);
    expect(await fetcher.exists('https://music.example.com/here')).toBe(true);
    expect(await fetcher.exists('https://music.example.com/gone')).toBe(false);
  });

  test('sends a known CORS-less default server straight to the proxy', async () => {
    const requested: string[] = [];
    const fetcher = createBemuseFetcher({
      pageHref: PAGE,
      proxiedOrigins: createStoredBemuseProxiedOrigins(undefined),
      fetch: async (url) => {
        requested.push(url);
        return new Response('{}');
      },
    });
    await fetcher.json('https://bmson.nekokan.dyndns.info/mettatunes/index.json');
    expect(requested).toEqual([
      'https://play.example/__url-load-proxy?url=https%3A%2F%2Fbmson.nekokan.dyndns.info%2Fmettatunes%2Findex.json',
    ]);
  });

  test('remembers an origin only once the proxy has reached it', async () => {
    const proxiedOrigins = createStoredBemuseProxiedOrigins(undefined);
    let proxyStatus = 502;
    const fetcher = createBemuseFetcher({
      pageHref: PAGE,
      proxiedOrigins,
      fetch: async (url) => {
        if (!url.startsWith(PAGE)) throw new TypeError('Failed to fetch');
        return new Response('', { status: proxyStatus });
      },
    });
    await expect(fetcher.bytes('https://down.example.com/a')).rejects.toThrow(/HTTP 502/);
    expect(proxiedOrigins.has('https://down.example.com')).toBe(false);
    proxyStatus = 200;
    await fetcher.bytes('https://down.example.com/a');
    expect(proxiedOrigins.has('https://down.example.com')).toBe(true);
  });
});

describe('createStoredBemuseProxiedOrigins', () => {
  test('keeps learned origins across visits, besides the known ones, and drops what is not an https origin', () => {
    const values = new Map<string, string>([
      [BEMUSE_PROXIED_ORIGINS_STORAGE_KEY, JSON.stringify(['https://a.example', 'http://b.example', 'nope', 1])],
    ]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    const first = createStoredBemuseProxiedOrigins(storage);
    expect(first.has('https://a.example')).toBe(true);
    expect(first.has('http://b.example')).toBe(false);
    expect(first.has('https://bmson.nekokan.dyndns.info')).toBe(true);
    first.add('https://c.example');
    first.add('https://bmson.nekokan.dyndns.info');
    expect(JSON.parse(values.get(BEMUSE_PROXIED_ORIGINS_STORAGE_KEY)!)).toEqual([
      'https://a.example',
      'https://c.example',
    ]);
    expect(createStoredBemuseProxiedOrigins(storage).has('https://c.example')).toBe(true);
  });

  test('keeps what two open tabs learned, each beside the other', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    const [first, second] = [createStoredBemuseProxiedOrigins(storage), createStoredBemuseProxiedOrigins(storage)];
    first.add('https://a.example');
    second.add('https://b.example');
    first.add('https://c.example');
    expect(JSON.parse(values.get(BEMUSE_PROXIED_ORIGINS_STORAGE_KEY)!)).toEqual([
      'https://a.example',
      'https://b.example',
      'https://c.example',
    ]);
  });

  test('works without storage, and with storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    for (const storage of [undefined, throwing]) {
      const origins = createStoredBemuseProxiedOrigins(storage);
      origins.add('https://a.example');
      expect(origins.has('https://a.example')).toBe(true);
    }
  });
});

describe('readResponseBytes', () => {
  test('tells what each part of the body brought', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.enqueue(new Uint8Array([4, 5]));
        controller.close();
      },
    });
    const counts: number[] = [];
    expect(await readResponseBytes(new Response(body), (count) => counts.push(count))).toEqual(
      new Uint8Array([1, 2, 3, 4, 5]),
    );
    expect(counts).toEqual([3, 2]);
  });
});

test('checks nested URLs before direct reads, proxy fallback and preview probes', async () => {
  const calls: string[] = [];
  const fetcher = createBemuseFetcher({
    pageHref: PAGE,
    proxiedOrigins: new Set(['https://localhost']),
    fetch: async (url) => {
      calls.push(url);
      return new Response('ok');
    },
  });
  await expect(fetcher.bytes('https://localhost/assets/metadata.json')).rejects.toThrow();
  await expect(fetcher.json('http://music.example.com/song.json')).rejects.toThrow();
  expect(await fetcher.exists('https://music.example.com/preview?token=unused')).toBe(false);
  expect(calls).toEqual([]);
});
