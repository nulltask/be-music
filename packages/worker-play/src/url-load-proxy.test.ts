import { describe, expect, test } from 'vite-plus/test';
import { resolveURLLoadProxyTarget, serveURLLoadProxy, URL_LOAD_PROXY_USER_AGENT } from './url-load-proxy.ts';

const ARCHIVE = 'https://example.com/song.zip';
const proxyURL = (url: string) => `https://play.be-music.app/__url-load-proxy?url=${encodeURIComponent(url)}`;

/** A fake upstream recording what it was asked: 304 when the request's If-None-Match is its ETag. */
function upstream(etag: string) {
  const requests: { url: string; headers: Headers }[] = [];
  const fetcher = async (input: URL, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers);
    requests.push({ url: input.href, headers });
    const validators = { etag, 'last-modified': 'Sat, 31 Oct 2026 00:00:00 GMT' };
    if (headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: validators });
    return new Response('zip', { headers: { ...validators, 'content-type': 'application/zip' } });
  };
  return { requests, fetcher };
}

describe('serveURLLoadProxy', () => {
  test('passes the archive through with its validators, cached but revalidated each time', async () => {
    const { requests, fetcher } = upstream('"v1"');
    const response = await serveURLLoadProxy(new Request(proxyURL(ARCHIVE)), fetcher);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('zip');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(response.headers.get('last-modified')).toBe('Sat, 31 Oct 2026 00:00:00 GMT');
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(requests[0]!.url).toBe(ARCHIVE);
  });

  test("answers an unchanged archive's revalidation with a bodiless 304", async () => {
    const { requests, fetcher } = upstream('"v1"');
    const request = new Request(proxyURL(ARCHIVE), {
      headers: { 'if-none-match': '"v1"', 'if-modified-since': 'Sat, 31 Oct 2026 00:00:00 GMT' },
    });
    const response = await serveURLLoadProxy(request, fetcher);
    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(requests[0]!.headers.get('if-none-match')).toBe('"v1"');
    expect(requests[0]!.headers.get('if-modified-since')).toBe('Sat, 31 Oct 2026 00:00:00 GMT');
  });

  test('downloads a changed archive again', async () => {
    const { fetcher } = upstream('"v2"');
    const request = new Request(proxyURL(ARCHIVE), { headers: { 'if-none-match': '"v1"' } });
    const response = await serveURLLoadProxy(request, fetcher);
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe('"v2"');
  });

  test('forwards no other browser header, such as cookies or the browser User-Agent', async () => {
    const { requests, fetcher } = upstream('"v1"');
    const request = new Request(proxyURL(ARCHIVE), { headers: { cookie: 'session=1', 'user-agent': 'Browser/1.0' } });
    await serveURLLoadProxy(request, fetcher);
    expect([...requests[0]!.headers.keys()]).toEqual(['user-agent']);
    expect(requests[0]!.headers.get('user-agent')).toBe(URL_LOAD_PROXY_USER_AGENT);
  });

  test('names itself upstream, since some hosts refuse a request without a User-Agent', async () => {
    const { requests, fetcher } = upstream('"v1"');
    await serveURLLoadProxy(new Request(proxyURL(ARCHIVE)), fetcher);
    expect(requests[0]!.headers.get('user-agent')).toBe('Be-Music URL proxy (+https://play.be-music.app)');
  });

  test('tells a HEAD request the archive size, unless it travels compressed', async () => {
    const sized = async (encoding?: string) =>
      serveURLLoadProxy(new Request(proxyURL(ARCHIVE), { method: 'HEAD' }), async () => {
        const headers: Record<string, string> = { 'content-length': '12345678' };
        if (encoding) headers['content-encoding'] = encoding;
        return new Response(null, { headers });
      });
    expect((await sized()).headers.get('content-length')).toBe('12345678');
    expect((await sized('gzip')).headers.get('content-length')).toBeNull();
  });

  test.each([
    'https://127.0.0.1/file',
    'https://[::1]/',
    'https://host.local/file',
    'https://example.com/?token=private',
  ])('validates initial and redirected targets before fetching %s', async (url) => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return Response.redirect(url);
    };
    expect((await serveURLLoadProxy(new Request(proxyURL(url)), fetcher)).status).toBe(400);
    expect(calls).toBe(0);
    const response = await serveURLLoadProxy(new Request(proxyURL(ARCHIVE)), fetcher);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(url);
    expect(calls).toBe(1);
  });

  test('follows relative redirects, drops validators across origins and bounds loops', async () => {
    const urls: string[] = [];
    const request = new Request(proxyURL(ARCHIVE), { headers: { 'if-none-match': 'private' } });
    const result = await serveURLLoadProxy(request, async (url, init) => {
      urls.push(url.href);
      expect(init.redirect).toBe('manual');
      if (urls.length === 1) return new Response(null, { status: 302, headers: { location: '/next' } });
      if (urls.length === 2) return Response.redirect('https://cdn.example.com/archive');
      expect(new Headers(init.headers).has('if-none-match')).toBe(false);
      return new Response('ok');
    });
    expect(await result.text()).toBe('ok');
    expect(urls).toEqual([ARCHIVE, 'https://example.com/next', 'https://cdn.example.com/archive']);
    let calls = 0;
    const loop = await serveURLLoadProxy(request, async () => {
      calls++;
      return Response.redirect(ARCHIVE);
    });
    expect(loop.status).toBe(502);
    expect(calls).toBe(6);
  });

  test.each([
    ['text/html; charset=utf-8', 'application/octet-stream'],
    ['application/xhtml+xml', 'application/octet-stream'],
    ['image/svg+xml', 'application/octet-stream'],
    ['text/xml', 'application/octet-stream'],
    ['text/javascript', 'application/octet-stream'],
    ['application/zip, text/html', 'application/octet-stream'],
    ['', 'application/octet-stream'],
    ['application/zip', 'application/zip'],
    ['application/json; charset=utf-8', 'application/json'],
    ['Audio/Ogg', 'audio/ogg'],
    ['image/png', 'image/png'],
  ])('answers %j as %s, sandboxed and unsniffed, with the bytes as they are', async (type, answered) => {
    const response = await serveURLLoadProxy(
      new Request(proxyURL(ARCHIVE)),
      async () =>
        new Response(new TextEncoder().encode('body'), { headers: type === '' ? {} : { 'content-type': type } }),
    );
    expect(response.headers.get('content-type')).toBe(answered);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(await response.text()).toBe('body');
  });

  test('sandboxes every other answer too: a revalidation, a size, an upstream error and a refusal', async () => {
    const page = async () => new Response('gone', { status: 404, headers: { 'content-type': 'text/html' } });
    const { fetcher } = upstream('"v1"');
    const conditional = new Request(proxyURL(ARCHIVE), { headers: { 'if-none-match': '"v1"' } });
    const answers = [
      await serveURLLoadProxy(conditional, fetcher),
      await serveURLLoadProxy(new Request(proxyURL(ARCHIVE), { method: 'HEAD' }), fetcher),
      await serveURLLoadProxy(new Request(proxyURL(ARCHIVE)), page),
      await serveURLLoadProxy(new Request(proxyURL(ARCHIVE)), () => Promise.reject(new TypeError('unreachable'))),
      await serveURLLoadProxy(new Request(proxyURL('http://example.com/a.zip')), fetcher),
      await serveURLLoadProxy(new Request(proxyURL(ARCHIVE), { method: 'POST' }), fetcher),
    ];
    expect(answers.map(({ status }) => status)).toEqual([304, 200, 404, 502, 400, 405]);
    for (const { headers } of answers) {
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
      expect(headers.get('content-type')).not.toMatch(/html|javascript|xml/);
    }
  });

  test('refuses other methods and targets it must not fetch', async () => {
    const { fetcher } = upstream('"v1"');
    expect((await serveURLLoadProxy(new Request(proxyURL(ARCHIVE), { method: 'POST' }), fetcher)).status).toBe(405);
    expect((await serveURLLoadProxy(new Request(proxyURL('http://example.com/a.zip')), fetcher)).status).toBe(400);
  });
});

describe('resolveURLLoadProxyTarget', () => {
  test('accepts https URLs only, without credentials', () => {
    expect(resolveURLLoadProxyTarget(ARCHIVE).href).toBe(ARCHIVE);
    expect(() => resolveURLLoadProxyTarget(null)).toThrow('missing url');
    expect(() => resolveURLLoadProxyTarget('http://example.com/a.zip')).toThrow('only https');
    expect(() => resolveURLLoadProxyTarget('https://user:pass@example.com/a.zip')).toThrow('credentials');
  });
});
