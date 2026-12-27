import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { answerURLLoadProxyRequest } from './url-load-proxy-plugin.ts';

const TARGET = 'https://example.test/table/header.json';

/** A body that sends some bytes and then fails, as undici's does when the upstream resets the connection. */
function interruptedBody(): ReadableStream<Uint8Array> {
  let sent = false;
  return new ReadableStream({
    pull(controller) {
      if (sent) controller.error(new TypeError('terminated'));
      else controller.enqueue(new TextEncoder().encode('partial'));
      sent = true;
    },
  });
}

describe('URL load proxy of the dev server', () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.close();
    server = undefined;
  });

  /** Serves the handler with `fetcher` in place of the network, and returns the proxy URL of `target`. */
  async function serve(fetcher: (input: URL, init: RequestInit) => Promise<Response>, target = TARGET) {
    const started = createServer((req, res) => void answerURLLoadProxyRequest(req, res, fetcher));
    server = started;
    await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(started.address() as AddressInfo).port}/?url=${encodeURIComponent(target)}`;
  }

  test('passes the status, content type and body of the upstream', async () => {
    const fetcher = vi.fn(async () => new Response('gone', { status: 410, headers: { 'content-type': 'text/html' } }));
    const response = await fetch(await serve(fetcher));
    expect(response.status).toBe(410);
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(response.headers.get('content-length')).toBe('4');
    expect(await response.text()).toBe('gone');
    expect(fetcher).toHaveBeenCalledWith(new URL(TARGET), expect.objectContaining({ method: 'GET' }));
  });

  test('answers 502 when the body fails part-way, and still answers the next request', async () => {
    const bodies = [interruptedBody(), 'whole'];
    const url = await serve(
      async () => new Response(bodies.shift(), { status: 200, headers: { 'content-type': 'audio/ogg' } }),
    );

    const failed = await fetch(url);
    expect(failed.status).toBe(502);
    expect(failed.headers.get('content-type')).toBeNull();
    expect(await failed.text()).toBe(`failed to fetch ${TARGET}: terminated`);

    const next = await fetch(url);
    expect(next.status).toBe(200);
    expect(await next.text()).toBe('whole');
  });

  test('answers 502 when the upstream cannot be reached', async () => {
    const response = await fetch(await serve(() => Promise.reject(new TypeError('fetch failed'))));
    expect(response.status).toBe(502);
    expect(await response.text()).toBe(`failed to fetch ${TARGET}: fetch failed`);
  });

  test('leaves out a reason phrase Node cannot send', async () => {
    const upstream = new Response('ok');
    Object.defineProperty(upstream, 'statusText', { value: '成功' });
    const response = await fetch(await serve(async () => upstream));
    expect(response.status).toBe(200);
    expect(response.statusText).toBe('OK');
    expect(await response.text()).toBe('ok');
  });

  test('answers HEAD without a body', async () => {
    const fetcher = vi.fn(async () => new Response(null, { headers: { 'content-type': 'application/zip' } }));
    const response = await fetch(await serve(fetcher), { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(fetcher).toHaveBeenCalledWith(new URL(TARGET), expect.objectContaining({ method: 'HEAD' }));
  });

  test('sandboxes every answer, as the deployed proxy does', async () => {
    const answers = [
      await fetch(await serve(async () => new Response('page', { headers: { 'content-type': 'text/html' } }))),
      await fetch(await serve(() => Promise.reject(new TypeError('fetch failed')))),
      await fetch(await serve(async () => new Response('unexpected'), 'http://example.test/header.json')),
    ];
    expect(answers.map(({ status }) => status)).toEqual([200, 502, 400]);
    for (const { headers } of answers) {
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    }
  });

  test('refuses other methods and targets that are not https', async () => {
    const fetcher = vi.fn(async () => new Response('unexpected'));
    const url = await serve(fetcher, 'http://example.test/header.json');
    expect((await fetch(url)).status).toBe(400);
    expect((await fetch(url, { method: 'POST' })).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
